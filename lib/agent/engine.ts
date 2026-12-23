import { detectOptOut, detectSlot, detectYesNo, type Slot } from "./parse";
import { detectLanguage, type Language } from "./language";
import { resolveDeliveryDate } from "./date";
import { t } from "./templates";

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
  | { kind: "handoff"; reason: string };

export type AgentState = {
  state: ConversationStateName;
  language: Language;
  attempts: number;
  context: {
    date?: string;
    slot?: Slot;
    actionType?: "reattempt";
  };
  handoffReason?: string;
};

export type HandleMessageInput = {
  state: AgentState;
  message: string;
  now: Date;
  reasonCode?: string;
};

export type HandleMessageResult = {
  state: AgentState;
  replies: string[];
  actions: AgentAction[];
};

function reply(state: AgentState, replies: string[]): HandleMessageResult {
  return { state, replies, actions: [] };
}

function withAction(state: AgentState, actions: AgentAction[], replies: string[]): HandleMessageResult {
  return { state, replies, actions };
}

function formatDateForConfirm(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
}

function confirmText(date: string, slot: Slot) {
  return "Please confirm: " + formatDateForConfirm(date) + ", " + slot + '. Reply "yes" to confirm or tell me what to change.';
}

export function handleMessage(input: HandleMessageInput): HandleMessageResult {
  const text = input.message.trim();
  const language = detectLanguage(text, input.state.language);
  const base: AgentState = { ...input.state, language, context: { ...input.state.context } };

  // 1. Opt-out
  if (detectOptOut(text)) {
    return withAction(
      { ...base, state: "OPTED_OUT" },
      [{ kind: "opt_out" }],
      [t(language, "opted_out")],
    );
  }

  // 5. Yes/no only meaningful in confirm
  if (base.state === "AWAIT_CONFIRM") {
    const yn = detectYesNo(text);
    if (yn === "yes") {
      if (base.context.actionType === "reattempt" && base.context.date && base.context.slot) {
        return withAction(
          { ...base, state: "DONE", attempts: 0 },
          [{ kind: "reattempt", date: base.context.date, slot: base.context.slot }],
          [`Confirmed. Delivery reattempt booked for ${formatDateForConfirm(base.context.date!)}, ${base.context.slot!}.`],
        );
      }
      return withAction(
        { ...base, state: "HANDOFF", handoffReason: "confirm_missing_context" },
        [{ kind: "handoff", reason: "confirm_missing_context" }],
        ["I've noted it. Our team will confirm this shortly."],
      );
    }
    if (yn === "no") {
      return reply(
        { ...base, state: "AWAIT_DETAILS", attempts: 0 },
        ["Okay. What day and time should we come?"],
      );
    }
    // fall through to parsing if they provided new details
  }

  // 6. Local parsers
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
      return withAction(
        { ...base, state: "HANDOFF", attempts, handoffReason: "not_understood" },
        [{ kind: "handoff", reason: "not_understood" }],
        [t(base.language, "handoff")],
      );
    }
    return reply(
      { ...base, state: base.state === "AWAIT_INTENT" ? "AWAIT_INTENT" : "AWAIT_DETAILS", attempts },
      [t(base.language, "not_understood")],
    );
  }

  // 8. Not understood
  const attempts = base.attempts + 1;
  if (attempts >= 2) {
    return withAction(
      { ...base, state: "HANDOFF", attempts, handoffReason: "not_understood" },
      [{ kind: "handoff", reason: "not_understood" }],
      [t(base.language, "handoff")],
    );
  }
  return reply({ ...base, attempts }, ["Sorry, I didn't understand. Please reply with the day and time (for example: tomorrow evening)."]);
}
