import {
  detectAbuse,
  detectDateNegation,
  detectKeepIntent,
  detectOptOut,
  detectPaymentQuestion,
  detectPrepaidIntent,
  detectPromiseRequest,
  detectRescheduleIntent,
  detectReturnIntent,
  detectSlot,
  detectSlotNegation,
  detectYesNo,
  hasActionableContent,
  hasDateMention,
  hasSlotMention,
  type Slot,
} from "./parse";
import { detectLanguage, type Language } from "./language";
import { DEFAULT_BRAND_CONFIG, type BrandConfig } from "../brand/config";
import {
  addDaysIso,
  allowedDeliveryDates,
  formatAllowedDates,
  formatDateForLanguage,
  isSlotPastForDate,
  isSundayIst,
  istDateISO,
  nextValidSlotForDate,
  resolveDeliveryDate,
} from "./date";
import { t } from "./templates";
import { parseAddressParts, isAddressComplete, looksLikeAddressText } from "./address";

export type ConversationStateName =
  | "AWAIT_INTENT"
  | "AWAIT_DETAILS"
  | "AWAIT_CONFIRM"
  | "DONE"
  | "HANDOFF"
  | "CLOSED"
  | "OPTED_OUT";

export type AgentAction =
  | { kind: "opt_out" }
  | { kind: "reattempt"; date: string; slot: Slot }
  | { kind: "address_update"; line1: string; landmark: string; pincode: string }
  | { kind: "payment_mode"; mode: "prepaid" }
  | { kind: "rto"; reason: string }
  | { kind: "handoff"; reason: string };

export type OutboxMapping = { kind: "outcome" | "opt_out"; action: "reattempt" | "address" | "prepaid" | "rto" | "opt_out" };

/** Maps an agent action to outbox (kind, action) for Layer 5. handoff => null (no TMS/outbox write). */
export function actionToOutbox(action: AgentAction): OutboxMapping | null {
  switch (action.kind) {
    case "opt_out":
      return { kind: "opt_out", action: "opt_out" };
    case "reattempt":
      return { kind: "outcome", action: "reattempt" };
    case "address_update":
      return { kind: "outcome", action: "address" };
    case "payment_mode":
      return action.mode === "prepaid" ? { kind: "outcome", action: "prepaid" } : null;
    case "rto":
      return { kind: "outcome", action: "rto" };
    case "handoff":
      return null;
  }
}

export type AgentState = {
  state: ConversationStateName;
  language: Language;
  attempts: number;
  context: {
    date?: string;
    slot?: Slot;
    line1?: string;
    landmark?: string;
    pincode?: string;
    actionType?: "reattempt" | "address_update" | "payment_mode_prepaid" | "rto";
    badPincodeCount?: number;
    /** True when the customer is rescheduling after an earlier confirmed outcome. */
    rescheduleOfDone?: boolean;
  };
  handoffReason?: string;
  /** Cost incurred for this shipment rescue (₹). Accumulated across outcomes. */
  rescueCost?: number;
};

export type PincodeCheck = { serviceable: boolean; pincode?: string } | null;
export type LlmHint = { intent?: string; confidence?: number; dayOffset?: number | null; slot?: Slot | null } | null;

export type HandleMessageInput = {
  state: AgentState;
  message: string;
  now: Date;
  reasonCode?: string;
  pincodeServiceable?: boolean | null; // compat
  pincodeCheck?: PincodeCheck;
  capabilities?: { allowPrepaid?: boolean; allowRto?: boolean; allowAddressUpdate?: boolean; allowReattempt?: boolean };
  mode?: "bot" | "human";
  llm?: LlmHint;
  /** Payment mode from shipment context (e.g. COD / prepaid). No PII. */
  paymentMode?: string | null;
  /** Cash-on-delivery amount (whole rupees) from shipment context. */
  codAmount?: number | null;
  /** Brand config for tone/allowed actions/languages per brand */
  brandConfig?: BrandConfig;
};

/**
 * Orchestrator control signals.
 * - check_pincode: caller must verify the pincode (serviceability) and re-call handleMessage
 *   with the same message/state context plus pincodeCheck bound to that pincode.
 *   Contract: when this is returned, there is NO action and NO state transition (state remains AWAIT_DETAILS).
 * - need_llm: caller may consult LLM for disambiguation (future).
 */
export type EngineControl = { type: "check_pincode" } | { type: "need_llm" };
export type EngineDebug = { reason?: string };

export type HandleMessageResult = {
  state: AgentState;
  replies: string[];
  actions: AgentAction[];
  control?: EngineControl;
  debug?: EngineDebug;
};

function reply(state: AgentState, replies: string[], extra?: Pick<HandleMessageResult, "control" | "debug">): HandleMessageResult {
  return { state, replies, actions: [], ...extra };
}

function withAction(state: AgentState, actions: AgentAction[], replies: string[], extra?: Pick<HandleMessageResult, "control" | "debug">): HandleMessageResult {
  return { state, replies, actions, ...extra };
}

function slotLabel(slot: Slot, language: Language): string {
  if (slot === "morning") return t(language, "slot_morning");
  if (slot === "afternoon") return t(language, "slot_afternoon");
  return t(language, "slot_evening");
}

function allowedText(now: Date, language: Language): string {
  return formatAllowedDates(allowedDeliveryDates(now), language);
}

function reattemptDetails(date: string, slot: Slot, language: Language): string {
  return `${formatDateForLanguage(date, language)}, ${slotLabel(slot, language)}`;
}

function confirmText(date: string, slot: Slot, language: Language) {
  return t(language, "confirm_reattempt", { details: reattemptDetails(date, slot, language) });
}

function formatInrAmount(amount: number, brandConfig?: BrandConfig): string {
  const cfg = brandConfig ?? DEFAULT_BRAND_CONFIG;
  return new Intl.NumberFormat(cfg.tone.addressForm === "formal" ? "en-IN" : "en-IN", { maximumFractionDigits: 0 }).format(Math.max(0, Math.trunc(amount)));
}

/**
 * Answer payment questions from shipment context only. Never guesses an amount:
 * unknown payment info hands off to a human.
 */
function answerPaymentQuestion(input: HandleMessageInput, base: AgentState): HandleMessageResult | null {
  if (!detectPaymentQuestion(input.message)) return null;
  // "Can I pay online?" after a COD failure is a switch request, not a question about the amount.
  if (input.reasonCode === "COD_NOT_READY" && detectPrepaidIntent(input.message)) return null;
  const mode = (input.paymentMode ?? "").trim().toLowerCase();
  const rawAmount = input.codAmount;
  const amount =
    typeof rawAmount === "number" && Number.isFinite(rawAmount) && rawAmount >= 0
      ? Math.trunc(rawAmount)
      : null;
  const isCod = /\b(cod|cash)\b/.test(mode) || mode.includes("cash_on_delivery");
  const isPrepaid = /\b(prepaid|online|paid|upi|card)\b/.test(mode);
  if (isCod && amount !== null && amount > 0) {
    return reply({ ...base, attempts: 0 }, [
      t(base.language, "pay_cod_amount", { amount: formatInrAmount(amount) }),
    ]);
  }
  if (isPrepaid || (isCod && amount === 0)) {
    return reply({ ...base, attempts: 0 }, [t(base.language, "pay_prepaid")]);
  }
  return handoff(base, "payment_info_missing", t(base.language, "pay_unknown"));
}

export function getOpening(reasonCode: string | undefined, language: Language): { text: string; debug?: EngineDebug } {
  switch (reasonCode) {
    case "CUSTOMER_NOT_REACHABLE":
      return { text: t(language, "opening_unreachable") };
    case "FUTURE_DELIVERY_REQUESTED":
      return { text: t(language, "opening_future_delivery") };
    case "ADDRESS_ISSUE":
      return { text: t(language, "opening_address_issue") };
    case "COD_NOT_READY":
      return { text: t(language, "opening_cod_not_ready") };
    case "CUSTOMER_REFUSED":
      return { text: t(language, "opening_refused") };
    default:
      return { text: t(language, "opening_generic"), debug: { reason: "unknown_reason_code" } };
  }
}

function getPincodeServiceableFor(input: HandleMessageInput, pincode: string | undefined): boolean | null {
  if (input.pincodeCheck && typeof input.pincodeCheck.serviceable === "boolean") {
    if (input.pincodeCheck.pincode) {
      return pincode && input.pincodeCheck.pincode === pincode ? input.pincodeCheck.serviceable : null;
    }
    // Backward compat: no pincode binding provided. Only trust when we have a current pincode.
    return pincode ? input.pincodeCheck.serviceable : null;
  }
  if (typeof input.pincodeServiceable === "boolean") {
    // Legacy compat: only trust when checking the current context pincode.
    return pincode ? input.pincodeServiceable : null;
  }
  return null;
}

function missingAddressAsk(parts: { line1?: string; landmark?: string; pincode?: string }, language: Language): string {
  if (!parts.line1 && !parts.landmark && !parts.pincode) return t(language, "ask_address");
  const missing: string[] = [];
  if (!parts.line1) missing.push(t(language, "addr_field_line1"));
  if (!parts.landmark) missing.push(t(language, "addr_field_landmark"));
  if (!parts.pincode) missing.push(t(language, "addr_field_pincode"));
  if (missing.length === 0) return t(language, "ask_address");
  // Keep it simple and safe (no PII). No hardcoded English.
  return t(language, "ask_address_missing", { missing: missing.join(", ") });
}

function handoff(state: AgentState, reason: string, message: string): HandleMessageResult {
  return withAction(
    { ...state, state: "HANDOFF", handoffReason: reason },
    [{ kind: "handoff", reason }],
    [message],
    { debug: { reason } },
  );
}

function capabilityAllowed(
  input: HandleMessageInput,
  action: "address_update" | "payment_mode_prepaid" | "rto" | "reattempt",
): boolean {
  // Use brand config capabilities if provided, fall back to global caps
  const brandConfig = input.brandConfig;
  if (brandConfig && brandConfig.allowedActions) {
    // Brand-specific allowed actions list
    return brandConfig.allowedActions.includes(action === "payment_mode_prepaid" ? "prepaid_switch" : action);
  }
  const caps = input.capabilities;
  if (!caps) return true;
  if (action === "address_update") return caps.allowAddressUpdate !== false;
  if (action === "payment_mode_prepaid") return caps.allowPrepaid !== false;
  if (action === "rto") return caps.allowRto !== false;
  if (action === "reattempt") return caps.allowReattempt !== false;
  return true;
}

function isPlausibleAddressFieldAnswer(text: string, state: AgentState): boolean {
  if (state.context.actionType !== "address_update" || state.state !== "AWAIT_DETAILS") return false;
  const missingLine1 = !state.context.line1;
  const missingLandmark = !state.context.landmark;
  const missingPincode = !state.context.pincode;
  if (!missingLine1 && !missingLandmark && !missingPincode) return false;
  const raw = text.trim();
  if (!raw) return false;
  // avoid capturing obvious non-address commands/messages
  if (detectOptOut(raw)) return false;
  if (detectPromiseRequest(raw)) return false;
  if (detectPrepaidIntent(raw) || detectReturnIntent(raw) || detectRescheduleIntent(raw)) return false;
  if (hasDateMention(raw) || hasSlotMention(raw)) return false;
  if (detectDateNegation(raw) || detectSlotNegation(raw)) return false;
  const yn = detectYesNo(raw);
  if (yn && raw.split(/\s+/).length <= 3) return false;
  // pincode-only answer is fine
  if (/\b\d{6}\b/.test(raw)) return true;
  // needs some alphanumeric content (Unicode-safe for Hindi/Tamil/etc.)
  if (!/[\p{L}\p{N}]/u.test(raw)) return false;
  // very short gibberish like "???" should not be captured
  const lettersDigits = raw.replace(/[^\p{L}\p{N}]/gu, "");
  if (lettersDigits.length < 3) return false;
  return true;
}

function findNextAvailableSlotDay(now: Date): { date: string; slot: Slot } | null {
  const todayIso = istDateISO(now);
  for (let i = 0; i <= 3; i++) {
    const date = addDaysIso(todayIso, i);
    if (isSundayIst(date)) continue;
    const slot = nextValidSlotForDate(date, now);
    if (slot) return { date, slot };
  }
  return null;
}

function slotOverReply(language: Language, now: Date): string {
  const next = findNextAvailableSlotDay(now);
  if (!next) return t(language, "handoff");
  return t(language, "slot_over");
}

function parseReattemptDetails(text: string, now: Date): { date?: string; slot?: Slot; dateNegated: boolean; slotNegated: boolean; dateReason?: "sunday" | "out_of_range" | "unknown" } {
  const slotNegated = detectSlotNegation(text);
  const dateNegated = detectDateNegation(text);
  const slot = !slotNegated ? detectSlot(text) : null;
  const dateRes = !dateNegated ? resolveDeliveryDate({ text, now }) : { ok: false as const, reason: "unknown" as const, suggestions: [] as string[] };
  return {
    date: dateRes.ok ? dateRes.date : undefined,
    slot: slot ?? undefined,
    dateNegated,
    slotNegated,
    dateReason: !dateRes.ok ? dateRes.reason : undefined,
  };
}

function hasConflictingReattemptDetails(state: AgentState, parsed: { date?: string; slot?: Slot }): boolean {
  if (state.context.actionType !== "reattempt") return false;
  if (parsed.date && state.context.date && parsed.date !== state.context.date) return true;
  if (parsed.slot && state.context.slot && parsed.slot !== state.context.slot) return true;
  return false;
}

function isDateBookable(dateIso: string, now: Date): boolean {
  const todayIso = istDateISO(now);
  const lastIso = addDaysIso(todayIso, 3);
  if (dateIso < todayIso || dateIso > lastIso) return false;
  return !isSundayIst(dateIso);
}

/**
 * Handles messages after an outcome was already confirmed (state DONE).
 * A reschedule request restarts the reattempt flow (with explicit re-confirmation);
 * any other message still goes to a human.
 */
function handlePostDone(input: HandleMessageInput, base: AgentState): HandleMessageResult {
  const text = input.message.trim();
  const slotNegated = detectSlotNegation(text);
  const dateNegated = detectDateNegation(text);
  const slot = !slotNegated ? detectSlot(text) : null;
  const dateRes = !dateNegated
    ? resolveDeliveryDate({ text, now: input.now })
    : { ok: false as const, reason: "unknown" as const, suggestions: [], allowed: allowedDeliveryDates(input.now) };
  const hasDate = dateRes.ok;
  const hasSlot = slot !== null;
  const wantsReschedule =
    detectRescheduleIntent(text) ||
    hasDate ||
    hasSlot ||
    hasDateMention(text) ||
    hasSlotMention(text);

  if (!wantsReschedule) {
    return handoff(base, "post_done_change", t(base.language, "handoff_post_done"));
  }
  if (!capabilityAllowed(input, "reattempt")) {
    return handoff(base, "capability_not_allowed", t(base.language, "handoff"));
  }

  const freshContext: AgentState["context"] = { actionType: "reattempt", rescheduleOfDone: true };

  if ((dateNegated && hasDateMention(text)) || (slotNegated && hasSlotMention(text))) {
    if (!hasDate && !hasSlot) {
      return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0, context: freshContext }, [
        t(base.language, "ask_day_slot_change"),
      ]);
    }
  }

  if (!dateRes.ok && !dateNegated && dateRes.reason === "sunday") {
    return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0, context: freshContext }, [
      t(base.language, "sunday_unavailable", { allowed: allowedText(input.now, base.language) }),
    ]);
  }
  if (!dateRes.ok && !dateNegated && dateRes.reason === "out_of_range") {
    return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0, context: freshContext }, [
      t(base.language, "out_of_range", { allowed: allowedText(input.now, base.language) }),
    ]);
  }

  const next: AgentState = { ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...freshContext } };
  if (hasDate) {
    next.context.date = dateRes.date;
  } else if (
    !dateNegated &&
    hasSlot &&
    typeof base.context.date === "string" &&
    isDateBookable(base.context.date, input.now)
  ) {
    // Slot-only change ("make it evening") keeps the previous date only if still bookable.
    next.context.date = base.context.date;
  }
  if (hasSlot) next.context.slot = slot;

  if (!next.context.date) return reply(next, [t(next.language, "ask_day")]);
  if (!next.context.slot) return reply(next, [t(next.language, "ask_slot")]);
  if (isSlotPastForDate(next.context.date, next.context.slot, input.now)) {
    next.context.slot = undefined;
    return reply(next, [slotOverReply(next.language, input.now)]);
  }
  next.state = "AWAIT_CONFIRM";
  return reply(next, [confirmText(next.context.date, next.context.slot, next.language)]);
}

function canSwitchToPrepaid(input: HandleMessageInput): boolean {
  return input.reasonCode === "COD_NOT_READY" || !/prepaid|online|paid/i.test(input.paymentMode ?? "");
}

function applyLlmHint(input: HandleMessageInput, base: AgentState): HandleMessageResult | null {
  const hint = input.llm;
  if (!hint || typeof hint.confidence !== "number" || hint.confidence < 0.55) return null;
  const intent = hint.intent;
  if (!intent) return null;
  // Rules-first safety: optout/abuse/promise decisions must not come from model.
  if (intent === "optout" || intent === "abuse" || intent === "promise" || intent === "unclear" || intent === "offtopic" || intent === "address") return null;
  if (intent === "prepaid" && canSwitchToPrepaid(input)) {
    if (!capabilityAllowed(input, "payment_mode_prepaid")) return handoff(base, "capability_not_allowed", t(base.language, "handoff"));
    return reply({ ...base, state: "AWAIT_CONFIRM", attempts: 0, context: { ...base.context, actionType: "payment_mode_prepaid" } }, [t(base.language, "confirm_prepaid")]);
  }
  if (intent === "return") {
    if (!capabilityAllowed(input, "rto")) return handoff(base, "capability_not_allowed", t(base.language, "handoff"));
    return reply({ ...base, state: "AWAIT_CONFIRM", attempts: 0, context: { ...base.context, actionType: "rto" } }, [t(base.language, "confirm_rto")]);
  }
  if (intent === "reschedule") {
    if (!capabilityAllowed(input, "reattempt")) return handoff(base, "capability_not_allowed", t(base.language, "handoff"));
    const next: AgentState = { ...base, context: { ...base.context, actionType: "reattempt" }, attempts: 0 };
    if (typeof hint.dayOffset === "number" && Number.isInteger(hint.dayOffset) && hint.dayOffset >= 0 && hint.dayOffset <= 3) {
      const date = addDaysIso(istDateISO(input.now), hint.dayOffset);
      if (isSundayIst(date)) return null;
      next.context.date = date;
    }
    if (hint.slot === "morning" || hint.slot === "afternoon" || hint.slot === "evening") {
      next.context.slot = hint.slot;
    }
    if (!next.context.date) return null; // need at least a date from LLM to be useful
    if (!next.context.slot) {
      next.state = "AWAIT_DETAILS";
      return reply(next, [t(next.language, "ask_slot")]);
    }
    if (isSlotPastForDate(next.context.date, next.context.slot, input.now)) {
      next.state = "AWAIT_DETAILS";
      next.context.slot = undefined;
      return reply(next, [slotOverReply(next.language, input.now)]);
    }
    next.state = "AWAIT_CONFIRM";
    return reply(next, [confirmText(next.context.date, next.context.slot, next.language)]);
  }
  return null;
}

export function handleMessage(input: HandleMessageInput): HandleMessageResult {
  const text = input.message.trim();
  const language = detectLanguage(text, input.state.language);
  const base: AgentState = { ...input.state, language, context: { ...input.state.context } };

  // 1. Opt-out (always wins)
  if (detectOptOut(text)) {
    return withAction(
      { ...base, state: "OPTED_OUT" },
      [{ kind: "opt_out" }],
      [t(language, "opted_out")],
    );
  }

  // Terminal states: do not resurrect or emit actions.
  if (base.state === "OPTED_OUT" || base.state === "CLOSED" || base.state === "HANDOFF") {
    return { state: base, replies: [], actions: [], debug: { reason: "terminal_state" } };
  }

  // 2. Human mode - pure core does not reply; orchestrator owns human handling.
  if (input.mode === "human") {
    return { state: base, replies: [], actions: [], debug: { reason: "human_mode" } };
  }

  // Payment questions are answered from shipment context; keep the current flow state.
  const payment = answerPaymentQuestion(input, base);
  if (payment) return payment;

  // Post-DONE: allow a reschedule request (re-confirmed before any write); hand off anything else.
  if (base.state === "DONE") {
    return handlePostDone(input, base);
  }

  // 3. Abuse (rule-first). Abusive+useful continues.
  if (detectAbuse(text) && !hasActionableContent(text)) {
    return { state: { ...base, state: "CLOSED" }, replies: [t(language, "abusive_close")], actions: [] };
  }

  // 4. Promise/refund/discount/free-delivery/exact-time request
  if (detectPromiseRequest(text)) {
    return reply(base, [t(language, "refuse_promise")]);
  }

  // 5. Yes/no only meaningful in confirm
  if (base.state === "AWAIT_CONFIRM") {
    const yn = detectYesNo(text);
    const parsed = parseReattemptDetails(text, input.now);

    // A new day we can't deliver on must never fall back to the previously offered day.
    const requested = resolveDeliveryDate({ text, now: input.now });
    if (!requested.ok && !parsed.dateNegated && (requested.reason === "sunday" || requested.reason === "out_of_range")) {
      const key = requested.reason === "sunday" ? "sunday_unavailable" : "out_of_range";
      return reply(
        { ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context, date: undefined, slot: parsed.slot ?? base.context.slot } },
        [t(base.language, key, { allowed: allowedText(input.now, base.language) })],
      );
    }

    // If user provided conflicting new details, do not confirm old slot.
    if (yn === "yes") {
      if (hasConflictingReattemptDetails(base, parsed)) {
        const next: AgentState = { ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context, actionType: "reattempt" } };
        if (parsed.date) next.context.date = parsed.date;
        if (parsed.slot) next.context.slot = parsed.slot;
        // If the new details are complete and valid, re-confirm them.
        if (next.context.date && next.context.slot) {
          if (isSlotPastForDate(next.context.date, next.context.slot, input.now)) {
            next.context.slot = undefined;
            return reply(next, [slotOverReply(next.language, input.now)]);
          }
          if (!capabilityAllowed(input, "reattempt")) {
            return handoff(next, "capability_not_allowed", t(next.language, "handoff"));
          }
          next.state = "AWAIT_CONFIRM";
          return reply(next, [confirmText(next.context.date, next.context.slot, next.language)]);
        }
        if (!next.context.date) return reply(next, [t(next.language, "ask_day")]);
        return reply(next, [t(next.language, "ask_slot")]);
      }
      // If user said yes but also gave negated date/slot, don't confirm old value blindly.
      if ((parsed.dateNegated || parsed.slotNegated) && (hasDateMention(text) || hasSlotMention(text))) {
        return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0 }, [t(base.language, "ask_day_slot_change")]);
      }

      if (base.context.actionType === "reattempt" && base.context.date && base.context.slot) {
        if (!capabilityAllowed(input, "reattempt")) {
          return handoff(base, "capability_not_allowed", t(language, "handoff"));
        }
        if (isSlotPastForDate(base.context.date, base.context.slot, input.now)) {
          const next: AgentState = { ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context, slot: undefined } };
          return reply(next, [slotOverReply(next.language, input.now)]);
        }
        return withAction(
          { ...base, state: "DONE", attempts: 0 },
          [{ kind: "reattempt", date: base.context.date, slot: base.context.slot }],
          [t(language, "confirmed_reattempt", { details: reattemptDetails(base.context.date, base.context.slot, language) })],
        );
      }
      if (base.context.actionType === "address_update" && base.context.line1 && base.context.landmark && base.context.pincode) {
        if (!capabilityAllowed(input, "address_update")) {
          return handoff(base, "capability_not_allowed", t(language, "handoff"));
        }
        return withAction(
          { ...base, state: "DONE", attempts: 0 },
          [{ kind: "address_update", line1: base.context.line1, landmark: base.context.landmark, pincode: base.context.pincode }],
          [t(language, "confirmed_address", { pincode: base.context.pincode })],
        );
      }
      if (base.context.actionType === "payment_mode_prepaid") {
        if (!capabilityAllowed(input, "payment_mode_prepaid")) {
          return handoff(base, "capability_not_allowed", t(language, "handoff"));
        }
        return withAction(
          { ...base, state: "DONE", attempts: 0 },
          [{ kind: "payment_mode", mode: "prepaid" }],
          [t(language, "confirmed_prepaid")],
        );
      }
      if (base.context.actionType === "rto") {
        if (!capabilityAllowed(input, "rto")) {
          return handoff(base, "capability_not_allowed", t(language, "handoff"));
        }
        return withAction(
          { ...base, state: "DONE", attempts: 0 },
          [{ kind: "rto", reason: "customer_refused_confirmed" }],
          [t(language, "confirmed_rto")],
        );
      }
      return handoff(base, "confirm_missing_context", t(language, "handoff_confirm_missing"));
    }

    if (yn === "no") {
      // "no make it tomorrow morning" / "no morning" => apply new details instead of just rejecting.
      const hasNewDetails = Boolean(parsed.date || parsed.slot) || looksLikeAddressText(text);
      if (base.context.actionType === "reattempt" && (parsed.date || parsed.slot)) {
        const next: AgentState = { ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context, actionType: "reattempt" } };
        if (parsed.date) next.context.date = parsed.date;
        if (parsed.slot) next.context.slot = parsed.slot;
        if (next.context.date && next.context.slot) {
          if (isSlotPastForDate(next.context.date, next.context.slot, input.now)) {
            next.context.slot = undefined;
            return reply(next, [slotOverReply(next.language, input.now)]);
          }
          if (!capabilityAllowed(input, "reattempt")) {
            return handoff(next, "capability_not_allowed", t(next.language, "handoff"));
          }
          next.state = "AWAIT_CONFIRM";
          return reply(next, [confirmText(next.context.date, next.context.slot, next.language)]);
        }
        if (!next.context.date) return reply(next, [t(next.language, "ask_day")]);
        return reply(next, [t(next.language, "ask_slot")]);
      }
      if (parsed.dateNegated || parsed.slotNegated) {
        return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context, actionType: base.context.actionType === "reattempt" ? "reattempt" : undefined, slot: parsed.slotNegated ? undefined : base.context.slot, date: parsed.dateNegated ? undefined : base.context.date } }, [t(base.language, "ask_day_slot_change")]);
      }
      if (base.context.actionType === "address_update") {
        if (hasNewDetails) {
          // fall through to address parsing below by not returning
        } else {
          return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context } }, [t(base.language, "ask_address")]);
        }
      } else if (base.context.actionType === "rto") {
        // User said no to return - ask what they want instead.
        if (hasNewDetails) {
          // fall through to parsing
        } else {
          return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context, actionType: undefined } }, [t(base.language, "ask_day")]);
        }
      } else if (base.context.actionType === "payment_mode_prepaid") {
        if (hasNewDetails) {
          // fall through
        } else {
          return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context, actionType: undefined } }, [t(base.language, "ask_day")]);
        }
      } else if (!hasNewDetails) {
        return reply(
          { ...base, state: "AWAIT_DETAILS", attempts: 0 },
          [t(base.language, "ask_day_slot_change")],
        );
      }
      // if hasNewDetails for non-address contexts, fall through to parsing
      if (!hasNewDetails) {
        // already returned
      }
    }

    // fall through to parsing if they provided new details / conflicting info
  }

  // 6. Local parsers (address, date, slot)

  // Address update flow (only for address-issue cases or active address correction)
  if (input.reasonCode === "ADDRESS_ISSUE" || base.context.actionType === "address_update") {
    const addressLike = looksLikeAddressText(text) || isPlausibleAddressFieldAnswer(text, base);
    const shouldHandleAddress = addressLike || (base.context.actionType === "address_update" && base.state === "AWAIT_DETAILS" && (looksLikeAddressText(text) || isPlausibleAddressFieldAnswer(text, base)));
    if (shouldHandleAddress) {
      // If user is clearly asking to reschedule (has date/slot) and not giving address-like content, let reattempt flow handle it.
      const wantsRescheduleInstead = !looksLikeAddressText(text) && (hasDateMention(text) || hasSlotMention(text)) && (detectRescheduleIntent(text) || input.reasonCode !== "ADDRESS_ISSUE");
      if (!wantsRescheduleInstead) {
        if (!capabilityAllowed(input, "address_update")) {
          return handoff(base, "capability_not_allowed", t(language, "handoff"));
        }
        const parts = parseAddressParts(text);
        const merged = {
          line1: parts.line1 ?? base.context.line1,
          landmark: parts.landmark ?? base.context.landmark,
          pincode: parts.pincode ?? base.context.pincode,
        };
        const hasAnyAddress = Boolean(parts.line1 || parts.landmark || parts.pincode);
        if (hasAnyAddress || (base.context.actionType === "address_update" && addressLike)) {
          const next: AgentState = { ...base, context: { ...base.context, ...merged, actionType: "address_update" } };
          const pincodeChanged = Boolean(parts.pincode && parts.pincode !== base.context.pincode);
          if (!isAddressComplete({ line1: next.context.line1 ?? null, landmark: next.context.landmark ?? null, pincode: next.context.pincode ?? null })) {
            next.state = "AWAIT_DETAILS";
            next.attempts = 0;
            return reply(next, [missingAddressAsk(next.context, next.language)]);
          }
          const serviceable = getPincodeServiceableFor(input, next.context.pincode);
          if (serviceable === false) {
            const badCount = (base.context.badPincodeCount ?? 0) + (pincodeChanged || base.context.badPincodeCount === undefined ? 1 : 1);
            next.context.badPincodeCount = badCount;
            next.context.pincode = undefined; // ask for a different one
            next.state = "AWAIT_DETAILS";
            next.attempts = 0;
            if (badCount >= 2) {
              return handoff(next, "pincode_not_serviceable", t(next.language, "handoff_bad_pincode"));
            }
            return reply(next, [t(next.language, "ask_different_pincode")]);
          }
          if (serviceable === true) {
            next.state = "AWAIT_CONFIRM";
            next.attempts = 0;
            const details = `${next.context.line1}, near ${next.context.landmark}, ${next.context.pincode}`;
            return reply(next, [t(next.language, "confirm_address", { details })]);
          }
          // Pincode present but no pincodeCheck provided by orchestrator: return control signal.
          // Contract: no action, no state transition; caller must re-call with matching pincodeCheck.
          next.state = "AWAIT_DETAILS";
          next.attempts = 0;
          return reply(next, [t(next.language, "ask_pincode_check")], { control: { type: "check_pincode" } });
        }
      }
    } else if (base.context.actionType === "address_update" && base.state === "AWAIT_DETAILS") {
      // We asked for missing address fields but got non-address text. Do not trap; fall through to normal handling.
    }
  }

  // Prepaid vs reschedule. Any COD delivery can switch, whatever the failure reason.
  if (canSwitchToPrepaid(input) && (base.state === "AWAIT_INTENT" || base.state === "AWAIT_DETAILS")) {
    const wantsPrepaid = detectPrepaidIntent(text);
    const wantsReschedule = detectRescheduleIntent(text);
    if (wantsPrepaid && !wantsReschedule) {
      if (!capabilityAllowed(input, "payment_mode_prepaid")) {
        return handoff(base, "capability_not_allowed", t(language, "handoff"));
      }
      return reply(
        { ...base, state: "AWAIT_CONFIRM", attempts: 0, context: { ...base.context, actionType: "payment_mode_prepaid" } },
        [t(base.language, "confirm_prepaid")],
      );
    }
    // if reschedule or ambiguous with date/slot, fall through to reattempt parsing
  }

  // CUSTOMER_REFUSED: keep/reschedule/yes => reschedule flow; return/cancel/no => confirm RTO
  if (input.reasonCode === "CUSTOMER_REFUSED" && (base.state === "AWAIT_INTENT" || base.state === "AWAIT_DETAILS")) {
    const yn = detectYesNo(text);
    const wantsReturn = detectReturnIntent(text) || (yn === "no" && !detectKeepIntent(text) && !detectRescheduleIntent(text));
    const wantsKeep = detectKeepIntent(text) || detectRescheduleIntent(text) || yn === "yes";
    const slot = detectSlotNegation(text) ? null : detectSlot(text);
    const dateRes = detectDateNegation(text) ? { ok: false as const, reason: "unknown" as const, suggestions: [] as string[] } : resolveDeliveryDate({ text, now: input.now });
    const hasDateOrSlot = dateRes.ok || slot !== null || hasDateMention(text) || hasSlotMention(text);

    if (wantsReturn && !hasDateOrSlot && !wantsKeep) {
      if (!capabilityAllowed(input, "rto")) {
        return handoff(base, "capability_not_allowed", t(language, "handoff"));
      }
      return reply(
        { ...base, state: "AWAIT_CONFIRM", attempts: 0, context: { ...base.context, actionType: "rto" } },
        [t(base.language, "confirm_rto")],
      );
    }
    // keep/reschedule/yes/date/slot falls through to reattempt parsing
    if (wantsKeep && !hasDateOrSlot) {
      return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0 }, [t(base.language, "ask_day")]);
    }
  }

  // A clear cancel request is honoured for any failure reason (still confirmed before any write).
  if (
    (base.state === "AWAIT_INTENT" || base.state === "AWAIT_DETAILS") &&
    detectReturnIntent(text) && !detectKeepIntent(text) && !detectRescheduleIntent(text) &&
    !hasDateMention(text) && !hasSlotMention(text)
  ) {
    if (!capabilityAllowed(input, "rto")) {
      return handoff(base, "capability_not_allowed", t(language, "handoff"));
    }
    return reply(
      { ...base, state: "AWAIT_CONFIRM", attempts: 0, context: { ...base.context, actionType: "rto" } },
      [t(base.language, "confirm_rto")],
    );
  }

  const slotNegated = detectSlotNegation(text);
  const dateNegated = detectDateNegation(text);
  const slot = !slotNegated ? detectSlot(text) : null;
  const dateRes = !dateNegated ? resolveDeliveryDate({ text, now: input.now }) : { ok: false as const, reason: "unknown" as const, suggestions: [] as string[] };
  const hasDate = dateRes.ok;
  const hasSlot = slot !== null;

  // Negated date/slot: do not select it. Ask what day/slot they want.
  if ((dateNegated && hasDateMention(text)) || (slotNegated && hasSlotMention(text))) {
    // If there is also a valid non-negated alternative in the same message, try to use it.
    // Our proximity-based negation only flags near-negated tokens; if none detected as selected, fall through.
    const hasUsableAlternative = hasDate || hasSlot;
    if (!hasUsableAlternative) {
      return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0 }, [t(base.language, "ask_day_slot_change")]);
    }
  }

  if (!dateRes.ok && dateRes.reason === "sunday" && !dateNegated) {
    return reply(
      { ...base, state: "AWAIT_DETAILS", attempts: 0 },
      [t(base.language, "sunday_unavailable", { allowed: allowedText(input.now, base.language) })],
    );
  }
  if (!dateRes.ok && dateRes.reason === "out_of_range" && !dateNegated) {
    return reply(
      { ...base, state: "AWAIT_DETAILS", attempts: 0 },
      [t(base.language, "out_of_range", { allowed: allowedText(input.now, base.language) })],
    );
  }

  if (hasDate || hasSlot) {
    const next: AgentState = { ...base, context: { ...base.context } };
    if (hasDate) next.context.date = dateRes.date;
    if (hasSlot) next.context.slot = slot;
    next.context.actionType = "reattempt";

    if (!next.context.date) {
      next.state = "AWAIT_DETAILS";
      next.attempts = 0;
      return reply(next, [t(next.language, "ask_day")]);
    }
    if (!next.context.slot) {
      next.state = "AWAIT_DETAILS";
      next.attempts = 0;
      return reply(next, [t(next.language, "ask_slot")]);
    }
    // Guard: today slot already over
    if (isSlotPastForDate(next.context.date, next.context.slot, input.now)) {
      next.state = "AWAIT_DETAILS";
      next.attempts = 0;
      next.context.slot = undefined;
      return reply(next, [slotOverReply(next.language, input.now)]);
    }
    if (!capabilityAllowed(input, "reattempt")) {
      return handoff(next, "capability_not_allowed", t(next.language, "handoff"));
    }
    next.state = "AWAIT_CONFIRM";
    next.attempts = 0;
    return reply(next, [confirmText(next.context.date, next.context.slot, next.language)]);
  }

  // If we're awaiting details but got no parseable date/slot, count as not understood.
  if (base.state === "AWAIT_DETAILS" || base.state === "AWAIT_INTENT") {
    const attempts = base.attempts + 1;
    if (attempts >= 2) {
      const llmResolved = applyLlmHint(input, { ...base, attempts });
      if (llmResolved) return llmResolved;
      return handoff(base, "not_understood", t(base.language, "handoff"));
    }
    const llmResolved = applyLlmHint(input, { ...base, state: base.state === "AWAIT_INTENT" ? "AWAIT_INTENT" : "AWAIT_DETAILS", attempts });
    if (llmResolved) return llmResolved;
    return reply(
      { ...base, state: base.state === "AWAIT_INTENT" ? "AWAIT_INTENT" : "AWAIT_DETAILS", attempts },
      [t(base.language, "not_understood")],
      { debug: { reason: "not_understood" } },
    );
  }

  // 8. Not understood
  const attempts = base.attempts + 1;
  if (attempts >= 2) {
    const llmResolved = applyLlmHint(input, { ...base, attempts });
    if (llmResolved) return llmResolved;
    return handoff(base, "not_understood", t(base.language, "handoff"));
  }
  const llmResolved = applyLlmHint(input, { ...base, attempts });
  if (llmResolved) return llmResolved;
  return reply({ ...base, attempts }, [t(base.language, "not_understood")], { debug: { reason: "not_understood" } });
}
