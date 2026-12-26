export type AddressParts = {
  line1: string | null;
  landmark: string | null;
  pincode: string | null;
};

const PINCODE_RE = /(?<!\d)(\d{6})(?!\d)/g;

export function extractPincode(text: string): string | null {
  const matches = [...text.matchAll(PINCODE_RE)].map((m) => m[1]).filter(Boolean);
  if (matches.length === 0) return null;
  // If multiple, prefer the last 6-digit token (common when user appends pincode).
  return matches[matches.length - 1] ?? null;
}

function clean(s: string): string {
  return s.replace(/\s+/g, " ").trim().replace(/[,\-]+$/g, "").trim();
}

/** Drops the chat around an address: complaints, apologies, "call me on", "pincode". */
function stripChatter(text: string): string {
  return text
    .replace(/[\s,.।!]*(?:thank you|thanks|thx|please|pls|धन्यवाद|நன்றி)[\s.!।]*$/i, "")
    .replace(/^[^,:]{0,30}?\baddress\s*(?:is\b|:|-)\s*/i, "")
    .replace(/^\s*mera\s+(?:ghar|pata)\s+/i, "")
    // The digits are already gone, so the word "pincode" left behind is only noise.
    .replace(/(?:pin\s?code|\bpin\b|पिनकोड|பின்கோடு)(?:\s+(?:is|hai)\b|\s*है)?\s*[:\-]?(?!\s*\d)/gi, " ")
    .replace(/[\s,.]*\b(?:phone|mobile)(?:\s+(?:number|no))?\.?[\s,.]*$/i, "")
    .replace(/[\s,.]+$/, "")
    .replace(/^[^.।!]*(?:wrong|missing|galat|गलत|தவறு)[^.।!]*[.।!]\s*/i, "")
    .replace(/^\s*(?:it is|it's|full address|correct address|new address|my address is)\s*[:\-]?\s*/i, "")
    .replace(/(?:sorry|maaf (?:karna|kijiye)|माफ़ कीजिए|माफ कीजिए|மன்னிக்கவும்)[\s,]*(?:है)?/gi, " ")
    .replace(/[\s,]*(?:please\s+)?(?:call me(?: on| at)?|my (?:phone|mobile|number)(?: number)?(?: is)?)(?=[\s,.]|$).*$/i, "")
    .replace(/[\s,]*(?:pin\s?code|\bpin\b|पिनकोड|பின்கோடு)\s*[:\-]?\s*\d{0,7}(?=[\s,.।]*(?:है)?[\s,.।]*$)/i, "")
    .replace(/,\s*(?:\d{4,5}|\d{7})[\s.]*$/, "") // a mistyped pincode
    .replace(/^[\s,.]*(?:(?:it is|hai)\b|है)?[\s,.।]*(?:(?:hai|है))?$/i, "");
}

export function parseAddressParts(text: string): AddressParts {
  const raw = text.trim();
  const pincode = extractPincode(raw);
  let withoutPincode = raw;
  if (pincode) {
    withoutPincode = raw.replace(new RegExp(`(?<!\\d)${pincode}(?!\\d)`), " ");
  }
  // Remove phone numbers to avoid PII leakage/corrupted address capture
  withoutPincode = withoutPincode.replace(/(?:\+?\d[\s-]?){10,13}/g, " ");

  withoutPincode = stripChatter(withoutPincode).trim();

  // Landmark markers (en/hinglish/hi/ta)
  const markerRe = /(near|landmark(?:\s+is\b)?|ke\s+paas|के\s+पास|அருகில்)\s*[:\-]?\s*(.*)$/i;
  const m = withoutPincode.match(markerRe);
  let landmark: string | null = null;
  let line1Part = withoutPincode;

  if (m) {
    const marker = m[1] ?? "";
    const after = m[2] ?? "";
    // Landmark is the text after marker, but stop if it contains another comma-separated pincode-like tail remnants.
    landmark = clean(after);
    line1Part = withoutPincode.slice(0, m.index ?? withoutPincode.length);
    // Remove dangling marker if any oddity.
    line1Part = line1Part.replace(new RegExp(`${marker}\\s*$`, "i"), "");
  }

  // Hindi, Hinglish and Tamil put the marker after the landmark: "…, SBI ATM ke paas".
  if (m && !landmark && /paas|पास|அருகில்/i.test(m[1] ?? "")) {
    const cut = line1Part.lastIndexOf(",");
    landmark = clean(line1Part.slice(cut + 1));
    line1Part = line1Part.slice(0, Math.max(0, cut));
  }

  // No "near": "opposite X" or "X ke peeche" is the landmark, keeping the direction word.
  if (!landmark) {
    const parts = line1Part.split(",").map((p) => p.trim()).filter(Boolean);
    const i = parts.findIndex((p) => /^(?:opp(?:osite|\.)?|behind|beside)\s|\s(?:ke\s+(?:peeche|saamne)|के\s+(?:पीछे|सामने))(?:\s+(?:hai|है))?$/i.test(p));
    if (i >= 0 && parts.length > 1) {
      landmark = clean(parts.splice(i, 1)[0] ?? "");
      line1Part = parts.join(", ");
    }
  }

  const line1 = clean(line1Part.replace(/\s+(?:hai|है)\s*(?=,|$)/gi, "")).replace(/[\s.।]+$/, "");

  return {
    line1: line1 || null,
    landmark: landmark || null,
    pincode,
  };
}

export function isAddressComplete(parts: AddressParts): boolean {
  return Boolean(parts.line1 && parts.landmark && parts.pincode && /^\d{6}$/.test(parts.pincode));
}

const LANDMARK_MARKER_RE = /(near|landmark|ke\s+paas|पास|के\s+पास|அருகில்)\s*[:\-]?\s*/i;
const ADDRESS_FRAGMENT_RE = /\b(house|flat|road|street|sector|block|plot|tower|floor|apartment|apt|bldg|building|lane|nagar|colony|gali|marg|village|area|phase|room|shop|office|no\.|opp|opposite|behind|beside)\b|#\s*\d|\b\d+\s*\/\s*\d+\b/i;

export function looksLikeAddressText(text: string): boolean {
  const raw = text.trim();
  if (!raw) return false;
  if (extractPincode(raw)) return true;
  if (LANDMARK_MARKER_RE.test(raw)) return true;
  if (ADDRESS_FRAGMENT_RE.test(raw)) return true;
  return false;
}
