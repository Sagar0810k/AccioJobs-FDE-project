import {
  detectAbuse,
  detectKeepIntent,
  detectOptOut,
  detectPrepaidIntent,
  detectPromiseRequest,
  detectRescheduleIntent,
  detectReturnIntent,
  detectSlot,
  detectYesNo,
  hasActionableContent,
  type Slot,
} from "./parse";
import { detectLanguage, type Language } from "./language";
import { resolveDeliveryDate } from "./date";
import { t } from "./templates";
import { parseAddressParts, isAddressComplete } from "./address";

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
  };
  handoffReason?: string;
};

export type PincodeCheck = { serviceable: boolean } | null;
export type LlmHint = { intent?: string; confidence?: number; dayOffset?: number | null; slot?: Slot | null } | null;

export type HandleMessageInput = {
  state: AgentState;
  message: string;
  now: Date;
  reasonCode?: string;
  pincodeServiceable?: boolean | null; // compat
  pincodeCheck?: PincodeCheck;
  capabilities?: { allowPrepaid?: boolean; allowRto?: boolean };
  mode?: "bot" | "human";
  llm?: LlmHint;
};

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

function formatDateForConfirm(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
}

function confirmText(date: string, slot: Slot) {
  return "Please confirm: " + formatDateForConfirm(date) + ", " + slot + '. Reply "yes" to confirm or tell me what to change.';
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

function getPincodeServiceable(input: HandleMessageInput): boolean | null {
  if (typeof input.pincodeServiceable === "boolean") return input.pincodeServiceable;
  if (input.pincodeCheck && typeof input.pincodeCheck.serviceable === "boolean") return input.pincodeCheck.serviceable;
  return null;
}

function missingAddressAsk(parts: { line1?: string; landmark?: string; pincode?: string }, language: Language): string {
  if (!parts.line1 && !parts.landmark && !parts.pincode) return t(language, "ask_address");
  const missing: string[] = [];
  if (!parts.line1) missing.push("house/flat");
  if (!parts.landmark) missing.push("landmark");
  if (!parts.pincode) missing.push("6-digit pincode");
  if (missing.length === 0) return t(language, "ask_address");
  // Keep it simple and safe (no PII).
  return "Please share the missing details: " + missing.join(", ") + ".";
}

function handoff(state: AgentState, reason: string, message: string): HandleMessageResult {
  return withAction(
    { ...state, state: "HANDOFF", handoffReason: reason },
    [{ kind: "handoff", reason }],
    [message],
    { debug: { reason } },
  );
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

  // Post-DONE change request guard
  if (base.state === "DONE") {
    return handoff(base, "post_done_change", t(language, "handoff_post_done"));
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
    if (yn === "yes") {
      if (base.context.actionType === "reattempt" && base.context.date && base.context.slot) {
        return withAction(
          { ...base, state: "DONE", attempts: 0 },
          [{ kind: "reattempt", date: base.context.date, slot: base.context.slot }],
          [`Confirmed. Delivery reattempt booked for ${formatDateForConfirm(base.context.date)}, ${base.context.slot}.`],
        );
      }
      if (base.context.actionType === "address_update" && base.context.line1 && base.context.landmark && base.context.pincode) {
        return withAction(
          { ...base, state: "DONE", attempts: 0 },
          [{ kind: "address_update", line1: base.context.line1, landmark: base.context.landmark, pincode: base.context.pincode }],
          [`Confirmed. Address updated (pincode ${base.context.pincode}).`],
        );
      }
      if (base.context.actionType === "payment_mode_prepaid") {
        return withAction(
          { ...base, state: "DONE", attempts: 0 },
          [{ kind: "payment_mode", mode: "prepaid" }],
          ["Confirmed. We will switch this delivery to prepaid (pay online)."],
        );
      }
      if (base.context.actionType === "rto") {
        return withAction(
          { ...base, state: "DONE", attempts: 0 },
          [{ kind: "rto", reason: "customer_refused_confirmed" }],
          ["Confirmed. We will return this delivery to sender."],
        );
      }
      return handoff(base, "confirm_missing_context", "I've noted it. Our team will confirm this shortly.");
    }
    if (yn === "no") {
      if (base.context.actionType === "address_update") {
        return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context } }, [t(base.language, "ask_address")]);
      }
      if (base.context.actionType === "rto") {
        // User said no to return - ask what they want instead.
        return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context, actionType: undefined } }, [t(base.language, "ask_day")]);
      }
      if (base.context.actionType === "payment_mode_prepaid") {
        return reply({ ...base, state: "AWAIT_DETAILS", attempts: 0, context: { ...base.context, actionType: undefined } }, [t(base.language, "ask_day")]);
      }
      return reply(
        { ...base, state: "AWAIT_DETAILS", attempts: 0 },
        ["Okay. What day and time should we come?"],
      );
    }
    // fall through to parsing if they provided new details
  }

  // 6. Local parsers (address, date, slot)

  // Address update flow (only for address-issue cases or active address correction)
  if (input.reasonCode === "ADDRESS_ISSUE" || base.context.actionType === "address_update") {
    const parts = parseAddressParts(text);
    const merged = {
      line1: parts.line1 ?? base.context.line1,
      landmark: parts.landmark ?? base.context.landmark,
      pincode: parts.pincode ?? base.context.pincode,
    };
    const hasAnyAddress = Boolean(parts.line1 || parts.landmark || parts.pincode);
    if (hasAnyAddress || base.context.actionType === "address_update") {
      const next: AgentState = { ...base, context: { ...base.context, ...merged, actionType: "address_update" } };
      const pincodeChanged = Boolean(parts.pincode && parts.pincode !== base.context.pincode);
      if (!isAddressComplete({ line1: next.context.line1 ?? null, landmark: next.context.landmark ?? null, pincode: next.context.pincode ?? null })) {
        next.state = "AWAIT_DETAILS";
        next.attempts = 0;
        return reply(next, [missingAddressAsk(next.context, next.language)]);
      }
      const serviceable = getPincodeServiceable(input);
      if (serviceable === false) {
        const badCount = (base.context.badPincodeCount ?? 0) + (pincodeChanged || base.context.badPincodeCount === undefined ? 1 : 1);
        next.context.badPincodeCount = badCount;
        next.context.pincode = undefined; // ask for a different one
        next.state = "AWAIT_DETAILS";
        next.attempts = 0;
        if (badCount >= 2) {
          return handoff(next, "pincode_not_serviceable", "I couldn't confirm a serviceable pincode. I'm connecting you with our team for help.");
        }
        return reply(next, ["This pincode is not serviceable. Please share a different 6-digit pincode."]);
      }
      if (serviceable === true) {
        next.state = "AWAIT_CONFIRM";
        next.attempts = 0;
        const details = `${next.context.line1}, near ${next.context.landmark}, ${next.context.pincode}`;
        return reply(next, [t(next.language, "confirm_address", { details })]);
      }
      // Pincode present but no pincodeCheck provided by orchestrator: return control signal.
      next.state = "AWAIT_DETAILS";
      next.attempts = 0;
      return reply(next, ["I can confirm the address after a quick pincode check."], { control: { type: "check_pincode" } });
    }
  }

  // COD_NOT_READY: prepaid vs reschedule
  if (input.reasonCode === "COD_NOT_READY" && (base.state === "AWAIT_INTENT" || base.state === "AWAIT_DETAILS")) {
    const wantsPrepaid = detectPrepaidIntent(text);
    const wantsReschedule = detectRescheduleIntent(text);
    if (wantsPrepaid && !wantsReschedule) {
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
    const slot = detectSlot(text);
    const dateRes = resolveDeliveryDate({ text, now: input.now });
    const hasDateOrSlot = dateRes.ok || slot !== null || /(today|tomorrow|kal|parso|aaj|days+after)/i.test(text);

    if (wantsReturn && !hasDateOrSlot && !wantsKeep) {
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

  const slot = detectSlot(text);
  const dateRes = resolveDeliveryDate({ text, now: input.now });
  const hasDate = dateRes.ok;
  const hasSlot = slot !== null;

  if (!dateRes.ok && dateRes.reason === "sunday") {
    return reply(
      { ...base, state: "AWAIT_DETAILS", attempts: 0 },
      [t(base.language, "sunday_unavailable")],
    );
  }
  if (!dateRes.ok && dateRes.reason === "out_of_range") {
    return reply(
      { ...base, state: "AWAIT_DETAILS", attempts: 0 },
      ["Please choose a day within the next 3 days (today to day after tomorrow)."],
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
    next.state = "AWAIT_CONFIRM";
    next.attempts = 0;
    return reply(next, [confirmText(next.context.date, next.context.slot)]);
  }

  // If we're awaiting details but got no parseable date/slot, count as not understood.
  if (base.state === "AWAIT_DETAILS" || base.state === "AWAIT_INTENT") {
    const attempts = base.attempts + 1;
    if (attempts >= 2) {
      return handoff(base, "not_understood", t(base.language, "handoff"));
    }
    return reply(
      { ...base, state: base.state === "AWAIT_INTENT" ? "AWAIT_INTENT" : "AWAIT_DETAILS", attempts },
      [t(base.language, "not_understood")],
    );
  }

  // 8. Not understood
  const attempts = base.attempts + 1;
  if (attempts >= 2) {
    return handoff(base, "not_understood", t(base.language, "handoff"));
  }
  return reply({ ...base, attempts }, ["Sorry, I didn't understand. Please reply with the day and time (for example: tomorrow evening)."]);
}
