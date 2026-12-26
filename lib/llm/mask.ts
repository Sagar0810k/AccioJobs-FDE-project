export type MaskResult = { masked: string; hadPii: boolean };

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
// Phone: optional +91/0 prefix, then 10 digits with optional separators; also 8-13 digit runs.
const PHONE_RE = /(?:\+?\d{1,3}[\s-]?)?(?:\d[\s-]?){9,12}\d/g;
// Indian pincode (6 digits) as standalone token
const PINCODE_RE = /\b\d{6}\b/g;
// House/flat/unit tokens like 12B, B-12, A/101, 221B, plot-7
const UNIT_RE = /\b(?:flat|house|plot|room|apt|apartment|tower|block|floor|no\.?|#)\s*[A-Za-z0-9/-]+\b/gi;
const ALNUM_UNIT_RE = /\b\d+[A-Za-z]{1,3}\b|\b[A-Za-z]{1,3}-?\d+[A-Za-z0-9/-]*\b/g;
// Remaining digit runs (2+) - English digits only
const DIGIT_RUN_RE = /\d{2,}/g;
// Hindi digits (०-९)
const HINDI_DIGIT_RE = /[\u0966-\u096F]/g;
// Tamil digits (௦-௯)
const TAMIL_DIGIT_RE = /[\u0BE6-\u0BEF]/g;
// Address keywords - when present, mask the rest of that segment more aggressively
// Includes English, Hindi (Devanagari), and Tamil keywords
const ADDRESS_MARKER_RE =
  /\b(near|landmark|ke\s+paas|sector|road|street|lane|nagar|colony|marg|gali|area|village|city|district|state|address|pata|ghar|paas|makaan|mohalla|gaon|shahar|jila|rajya)\b|(?:पास|पता|घर|मकान|गली|मोहल्ला|गाँव|गांव|शहर|जिला|राज्य|अड़ोस|पड़ोस|नज़दीक|नजदीक|அருகில்|முகவரி|வீடு|தெரு|ஊர்|நகரம்|மாவட்டம்|மாநிலம்)/giu;

function assertString(input: unknown): asserts input is string {
  if (typeof input !== "string") throw new Error("mask_input_not_string");
}

/** Mask phone, email, pincode, units and digit runs from customer text before sending to LLM. */
export function maskDigitsAndPii(text: string): string {
  assertString(text);
  let out = text;
  out = out.replace(EMAIL_RE, "[EMAIL]");
  // Mask phone before pincode so 10-digit numbers don't become partials.
  out = out.replace(PHONE_RE, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length >= 8) return "[PHONE]";
    return m;
  });
  out = out.replace(PINCODE_RE, "[PINCODE]");
  out = out.replace(UNIT_RE, "[UNIT]");
  out = out.replace(ALNUM_UNIT_RE, (m) => (/\d/.test(m) ? "[UNIT]" : m));
  // Mask Hindi digits
  out = out.replace(HINDI_DIGIT_RE, "[HINDI_NUM]");
  // Mask Tamil digits
  out = out.replace(TAMIL_DIGIT_RE, "[TAMIL_NUM]");
  out = out.replace(DIGIT_RUN_RE, "[NUM]");
  return out;
}

/** Mask address markers and surrounding text more aggressively when markers are present. */
function maskAddressSegment(masked: string): string {
  if (ADDRESS_MARKER_RE.test(masked)) {
    ADDRESS_MARKER_RE.lastIndex = 0;
    masked = masked.replace(
      /(\b(?:near|landmark|ke\s+paas|sector|road|street|lane|nagar|colony|marg|gali|area|village|city|district|state|address|pata|ghar|मकान|पास|सड़क|मार्ग|அருகில்|முகவரி|வீடு|தெரு|ஊர்|நகரம்|மாவட்டம்|மாநிலம்)\b)\s*[:,-]?\s*([^\n,]{0,60})/giu,
      (_m, marker: string) => `${marker} [ADDR]`,
    );
  }
  return masked;
}

/** Mask repeated mask tags and collapse spaces. */
function collapseMasks(masked: string): string {
  // Collapse repeated mask tags a bit.
  masked = masked.replace(/(\[(?:PHONE|PINCODE|EMAIL|UNIT|NUM|ADDR)\]\s*){3,}/g, (m) => {
    const tags = m.match(/\[(?:PHONE|PINCODE|EMAIL|UNIT|NUM|ADDR)\]/g) ?? [];
    const uniq: string[] = [];
    for (const t of tags) if (uniq[uniq.length - 1] !== t) uniq.push(t);
    return uniq.slice(0, 3).join(" ") + " ";
  });
  masked = masked.replace(/\s{2,}/g, " ").trim();
  return masked;
}

/** Send text through PII masking pipeline for LLM safety. */
export function maskForLlm(input: unknown): MaskResult {
  assertString(input);
  const original = input;
  let masked = original;

  // Phone numbers spelled out ("nine eight seven…", "nau aath saat…") and self-introductions.
  const word = "(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|double|triple|shunya|ek|do|teen|char|paanch|panch|chhe|saat|aath|nau)";
  masked = masked.replace(new RegExp(`\\b${word}(?:[\\s,-]+${word}){4,}\\b`, "gi"), "[PHONE]");
  masked = masked.replace(/\b(my name is|i am|i'm|this is|mera naam|naam)\s+[\p{L}]+(?:\s+[\p{L}]+)?/giu, "$1 [NAME]");
  masked = masked.replace(/(मेरा नाम|என் பெயர்)\s+\S+/g, "$1 [NAME]");

  // Spelled-out digits in Devanagari and Tamil.
  for (const w of ["शून्य|एक|दो|तीन|चार|पांच|पाँच|छह|छः|सात|आठ|नौ", "பூஜ்யம்|ஒன்று|இரண்டு|மூன்று|நான்கு|ஐந்து|ஆறு|ஏழு|எட்டு|ஒன்பது"]) {
    masked = masked.replace(new RegExp(`(?:${w})(?:[\\s,-]+(?:${w})){4,}`, "g"), "[PHONE]");
  }
  // Names after an honorific, building names, and directions to a place.
  masked = masked.replace(/\b(mr|mrs|ms|shri|smt|dr)\.?\s+\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+)?/giu, "$1 [NAME]");
  masked = masked.replace(/(?:\p{Lu}\p{L}+\s+){1,2}(?:Bhawan|Bhavan|Niwas|Nivas|Villa|Apartments?|Tower|Residency|Mandir|Nagar)\b/gu, "[ADDR]");
  masked = masked.replace(/\b(behind|opposite|beside|next to)\s+[^,.\n]{1,60}/gi, "$1 [ADDR]");
  masked = masked.replace(/[^,.\n]{1,60}?\s+(ke\s+(?:peeche|saamne|paas)|के\s+(?:पीछे|सामने|पास))/gi, "[ADDR] $1");

  masked = masked.replace(EMAIL_RE, "[EMAIL]");
  masked = masked.replace(PHONE_RE, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length >= 8) return "[PHONE]";
    return m;
  });
  masked = masked.replace(PINCODE_RE, "[PINCODE]");
  masked = masked.replace(UNIT_RE, "[UNIT]");
  masked = masked.replace(ALNUM_UNIT_RE, (m) => (/\d/.test(m) ? "[UNIT]" : m));

  // If address markers are present, mask the rest of that segment more aggressively.
  masked = maskAddressSegment(masked);

  // Mask Hindi and Tamil digits
  masked = masked.replace(HINDI_DIGIT_RE, "[HINDI_NUM]");
  masked = masked.replace(TAMIL_DIGIT_RE, "[TAMIL_NUM]");

  masked = masked.replace(DIGIT_RUN_RE, "[NUM]");

  // Collapse repeated masks/spaces a bit.
  masked = collapseMasks(masked);

  return { masked, hadPii: masked !== original };
}

/** Returns true when text appears to contain obvious PII/digits that should not be sent to LLM. */
export function looksSensitiveForLlm(text: string): boolean {
  assertString(text);
  return (
    EMAIL_RE.test(text) ||
    PHONE_RE.test(text) ||
    PINCODE_RE.test(text) ||
    ALNUM_UNIT_RE.test(text) ||
    ADDRESS_MARKER_RE.test(text) ||
    HINDI_DIGIT_RE.test(text) ||
    TAMIL_DIGIT_RE.test(text)
  );
}