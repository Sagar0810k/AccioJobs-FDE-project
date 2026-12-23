export type Language = "en" | "hinglish" | "hi" | "ta";

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const TAMIL_RE = /[\u0B80-\u0BFF]/;
const HINGLISH_MARKERS = [
  "kal", "parso", "aaj", "haan", "nahi", "theek", "thik", "shaam", "sham", "subah", "dopahar",
  "bhej", "bhejna", "band", "karo", "mat", "ghar", "pata", "naya",
];

export function detectLanguage(text: string, previous?: Language | null): Language {
  const raw = text.trim();
  const t = raw.toLowerCase();

  if (DEVANAGARI_RE.test(raw)) return "hi";
  if (TAMIL_RE.test(raw)) return "ta";

  const isLoneAck = /^(ok|okay|k|👍|yes|no|haan|han|nahi|ஆம்|சரி|हाँ|नहीं)$/i.test(t);
  if (isLoneAck && previous) return previous;

  const words = t.split(/[^a-zA-Z]+/).filter(Boolean);
  const markerHits = words.filter((w) => HINGLISH_MARKERS.includes(w)).length;
  if (markerHits > 0) return "hinglish";

  return "en";
}
