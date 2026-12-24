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

export function parseAddressParts(text: string): AddressParts {
  const raw = text.trim();
  const pincode = extractPincode(raw);
  let withoutPincode = raw;
  if (pincode) {
    withoutPincode = raw.replace(new RegExp(`(?<!\\d)${pincode}(?!\\d)`), " ");
  }
  // Remove phone numbers to avoid PII leakage/corrupted address capture
  withoutPincode = withoutPincode.replace(/(?:\+?\d[\s-]?){10,13}/g, " ");

  // Landmark markers (en/hinglish/hi/ta)
  const markerRe = /(near|landmark|ke\s+paas|के\s+पास|அருகில்)\s*[:\-]?\s*(.+)$/i;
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

  const line1 = clean(line1Part);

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
