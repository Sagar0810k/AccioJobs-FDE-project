// Language mapping: ISO -> native name + script detection
export const languageMap: Record<string, { native: string; script: "latn" | "devanagari" | "tamil" | "bengali" | "unknown"; flag: string }> = {
  en: { native: "English", script: "latn", flag: "🇺🇸" },
  hi: { native: "Hindi", script: "devanagari", flag: "🇮🇳" },
  ta: { native: "தமிழ்", script: "tamil", flag: "🇮🇳" },
  "hinglish": { native: "Hinglish", script: "latn", flag: "🇮🇳" },
};

// Welcome messages per language (no LLM, rule-based)
export const welcomeMessages: Record<string, string> = {
  en: "Hi! We noticed a delivery issue. Can you help us with one question: What would you like to do next?",
  hi: "नमस्ते! एक डिलीवरी समस्या देखी गई है। क्या आप एक प्रश्न का उत्तर दे सकते हैं: अगला कदम क्या है?",
  ta: "ஹலோ! ஒரு consegna ச échec காவலை காண inspections. நீங்கள் ஒன்றை செய்ய வேண்டும்: அடுத்த படம் என்ன?",
  hinglish: "Namaste! Ek delivery problem dekha gaya hai. Kya aap ek sawal ka jawab de sakte hain: Agla kadam kya hai?",
};

// Prompt templates per language (rule-based, no LLM)
export const promptTemplates: Record<string, (slot: string) => string> = {
  en: (slot) => `One question: "Can you confirm delivery for ${slot}?"`,
  hi: (slot) => `एक प्रश्न: क्या आप ${slot} की डिलीवरी की पुष्टि कर सकते हैं?`,
  ta: (slot) => `ஒரு câu hỏi: "${slot}" என்ற டிலivery_confirmed_confirm?`,
  hinglish: (slot) => `Ek sawal: "${slot}" shayad delivery confirm kar sakte hain?`,
};

// STOP keyword detection per language
export const stopKeywords: Record<string, RegExp> = {
  en: /^STOP$/i,
  hi: /^STOP$/i,
  ta: /^STOP$/i,
  hinglish: /^[Ss][Tt][Oo][Pp]$/,
};

// Outcome types
export type Outcome = {
  type: "reattempt" | "address_updated" | "prepaid_switch" | "rto_confirmed" | "refused" | "abandoned";
  slot?: string;
  pincode?: string;
  landmark?: string;
  payment_mode?: "prepaid" | "cod";
};

// Parse customer reply into structured outcome (rule-based)
export function parseCustomerReply(
  reply: string
): { outcome: Outcome; normalized: string } | null {
  const normalized = reply.trim().toLowerCase();

  // Check STOP first
  for (const [, re] of Object.entries(stopKeywords)) {
    if (re.test(normalized)) {
      return {
        outcome: { type: "refused" },
        normalized,
      };
    }
  }

  // Try slot matching (simple patterns)
  const slotMatch = normalized.match(/(\d+)\s*([ea]r|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i);
  if (slotMatch) {
    return {
      outcome: { type: "reattempt", slot: slotMatch[0] },
      normalized,
    };
  }

  // Check for address keywords
  if (normalized.includes("pincode") || normalized.includes("pin")) {
    const pincodeMatch = normalized.match(/\b\d{6}\b/);
    if (pincodeMatch) {
      return {
        outcome: { type: "address_updated", pincode: pincodeMatch[0] },
        normalized,
      };
    }
  }

  // Check for prepaid switch
  if (normalized.includes("prepaid") || normalized.includes("switch to prepaid")) {
    return {
      outcome: { type: "prepaid_switch" },
      normalized,
    };
  }

  // Check for RTO
  if (normalized.includes("rto") || normalized.includes("return to origin")) {
    return {
      outcome: { type: "rto_confirmed" },
      normalized,
    };
  }

  // Default: unknown outcome, ask for clarification
  return {
    outcome: { type: "abandoned" },
    normalized,
  };
}

// Get the prompt for the current slot
export function getPrompt(language: Language, slot: string): string {
  switch (language) {
    case "en":
      return `One question: "Can you confirm delivery for ${slot}?"`;
    case "hi":
      return `एक प्रश्न: क्या आप ${slot} की डिलीवरी की पुष्टि कर सकते हैं?`;
    case "ta":
      return `ஒரு câu hỏi: "${slot}" என்ற டிலivery_confirmed_confirm?`;
    case "hinglish":
      return `Ek sawal: "${slot}" shayad delivery confirm kar sakte hain?`;
    default:
      return `One question: "Can you confirm delivery for ${slot}?"`;
  }
}

// Detect language from customer text (Hinglish/English/Hindi/Tamil)
export function detectLanguage(text: string, currentLanguage?: string): Language {
  const normalized = text.trim();
  const len = normalized.length;
  // Check for Tamil script characters
  if (/[\u0B80-\u0BFF]/.test(normalized)) return "ta" as Language;
  // Check for Devanagari (Hindi) script characters
  if (/[\u0900-\u097F]/.test(normalized)) return "hi" as Language;
  // Check for Hinglish patterns (common Hindi words in Latin script)
  // Words that are Hindi in Latin script and not also English.
  const hinglish = /\b(hai|hain|nahi|nahin|haan|kya|kyun|karo|karna|kal|parso|aaj|mera|meri|mujhe|aap|theek|thik|lunga|sakta|sakti|hoon|tha|thi|bhejo|sahi|ghar|subah|shaam|dopahar|galat|paas|chahiye|abhi|baad|batao|bekaar|pehle|phir|toh)\b/i;
  if (hinglish.test(normalized)) return "hinglish" as Language;
  // Short neutral replies ("ok", "yes correct") keep the conversation's language.
  if (len <= 3 || /^(yes|no|ok|okay|sure|correct|confirm|yes,? correct|stop|unsubscribe)[\s.!]*$/i.test(normalized)) return (currentLanguage || "en") as Language;
  return "en";
}

// Language type for supported languages
export type Language = "en" | "hi" | "ta" | "hinglish";

// Format outcome for TMS write-back
export function formatOutcomeForTMS(outcome: Outcome): Record<string, unknown> {
  const result: Record<string, unknown> = { outcome_type: outcome.type };
  if (outcome.slot) result.slot = outcome.slot;
  if (outcome.pincode) result.pincode = outcome.pincode;
  if (outcome.landmark) result.landmark = outcome.landmark;
  if (outcome.payment_mode) result.payment_mode = outcome.payment_mode;
  return result;
}
