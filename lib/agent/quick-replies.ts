export type QuickReplyLanguage = "en" | "hinglish" | "hi" | "ta";

type Phrases = {
  reschedule: string;
  rescheduleTomorrow: string;
  rescheduleDayAfter: string;
  prepaid: string;
  keep: string;
  returnToSender: string;
  tomorrow: string;
  dayAfter: string;
  morning: string;
  afternoon: string;
  evening: string;
  confirmYes: string;
  confirmNo: string;
};

/**
 * Quick replies are real customer messages: every phrase must be understood by the
 * rules-first parser (see lib/agent/quick-replies.test.ts).
 */
const PHRASES: Record<QuickReplyLanguage, Phrases> = {
  en: {
    reschedule: "Reschedule delivery",
    rescheduleTomorrow: "Reschedule tomorrow",
    rescheduleDayAfter: "Reschedule day after tomorrow",
    prepaid: "Prepaid",
    keep: "Keep delivery",
    returnToSender: "Return to sender",
    tomorrow: "Tomorrow",
    dayAfter: "Day after tomorrow",
    morning: "Morning",
    afternoon: "Afternoon",
    evening: "Evening",
    confirmYes: "Yes, confirm",
    confirmNo: "No, change it",
  },
  hinglish: {
    reschedule: "Reschedule karo",
    rescheduleTomorrow: "Kal reschedule karo",
    rescheduleDayAfter: "Parso reschedule karo",
    prepaid: "Prepaid karo",
    keep: "Delivery keep karo",
    returnToSender: "Return kar do",
    tomorrow: "Kal",
    dayAfter: "Parso",
    morning: "Subah",
    afternoon: "Dopahar",
    evening: "Shaam",
    confirmYes: "Haan, confirm karo",
    confirmNo: "Nahi, badlo",
  },
  hi: {
    reschedule: "डिलीवरी रीशेड्यूल करें",
    rescheduleTomorrow: "कल रीशेड्यूल करें",
    rescheduleDayAfter: "परसों रीशेड्यूल करें",
    prepaid: "Prepaid करें",
    keep: "डिलीवरी रखें",
    returnToSender: "वापस भेजें",
    tomorrow: "कल",
    dayAfter: "परसों",
    morning: "सुबह",
    afternoon: "दोपहर",
    evening: "शाम",
    confirmYes: "हाँ, ठीक है",
    confirmNo: "नहीं, बदलें",
  },
  ta: {
    reschedule: "Reschedule செய்யவும்",
    rescheduleTomorrow: "நாளை Reschedule செய்யவும்",
    rescheduleDayAfter: "நாளை மறுநாள் Reschedule செய்யவும்",
    prepaid: "Prepaid செய்யவும்",
    keep: "Delivery-ஐ keep செய்யவும்",
    returnToSender: "Return செய்யவும்",
    tomorrow: "நாளை",
    dayAfter: "நாளை மறுநாள்",
    morning: "காலை",
    afternoon: "மதியம்",
    evening: "மாலை",
    confirmYes: "ஆம், சரி",
    confirmNo: "இல்லை, மாற்று",
  },
};

function langKey(lang: string | null | undefined): QuickReplyLanguage {
  const l = (lang ?? "").toLowerCase();
  if (l === "hi" || l === "hinglish" || l === "ta") return l;
  return "en";
}

export type QuickReplyInput = {
  state: string | null | undefined;
  language?: string | null;
  reasonCode?: string | null;
  context?: Record<string, unknown> | null;
};

/**
 * Pure helper: returns localized quick replies that are valid next messages for the
 * current state. Never returns chips for closed/terminal states or free-text flows.
 */
export function getQuickReplies(input: QuickReplyInput): string[] {
  const p = PHRASES[langKey(input.language)];
  const state = (input.state ?? "").toUpperCase();
  const reason = (input.reasonCode ?? "").toUpperCase();
  const ctx = input.context ?? {};

  if (state === "AWAIT_CONFIRM") return [p.confirmYes, p.confirmNo];

  if (state === "AWAIT_DETAILS") {
    if (ctx.actionType === "address_update" || reason === "ADDRESS_ISSUE") return [];
    const hasDate = typeof ctx.date === "string" && ctx.date.length > 0;
    const hasSlot = ctx.slot === "morning" || ctx.slot === "afternoon" || ctx.slot === "evening";
    if (!hasDate) return [p.tomorrow, p.dayAfter];
    if (!hasSlot) return [p.morning, p.afternoon, p.evening];
    return [];
  }

  if (state === "AWAIT_INTENT") {
    if (reason === "ADDRESS_ISSUE") return [];
    if (reason === "CUSTOMER_REFUSED") return [p.keep, p.returnToSender];
    if (reason === "COD_NOT_READY") return [p.rescheduleTomorrow, p.prepaid];
    return [p.rescheduleTomorrow, p.rescheduleDayAfter];
  }

  if (state === "DONE") return [p.reschedule];

  return [];
}
