export type Slot = "morning" | "afternoon" | "evening";
export type YesNo = "yes" | "no";

function norm(text: string) {
  return text.trim().toLowerCase();
}

function hasAny(t: string, patterns: RegExp[]): boolean {
  return patterns.some((p) => p.test(t));
}

export function detectSlot(text: string): Slot | null {
  const t = norm(text);
  if (hasAny(t, [/\b(morning|subah)\b/i, /सुबह/, /காலை/])) return "morning";
  if (hasAny(t, [/\b(afternoon|dopahar)\b/i, /दोपहर/, /மதியம்/])) return "afternoon";
  if (hasAny(t, [/\b(evening|shaam|sham)\b/i, /शाम/, /மாலை/])) return "evening";
  return null;
}

export function detectYesNo(text: string): YesNo | null {
  const t = norm(text);
  // Check no first for phrases like "not now"? but keep simple.
  if (hasAny(t, [/\b(no|nahi|nah)\b/i, /नहीं/, /இல்லை/])) return "no";
  if (hasAny(t, [/\b(yes|haan|han|ha|sahi|theek|ok|okay)\b/i, /हाँ/, /सही/, /ठीक/, /ஆம்/, /சரி/])) return "yes";
  return null;
}

export function detectOptOut(text: string): boolean {
  const raw = text.trim();
  const t = norm(raw);
  if (!t) return false;

  // Whole message is STOP/stop
  if (t === "stop") return true;

  // Clear stop-messaging phrases
  const patterns = [
    /\bstop\s+(messaging|message|messages|sending|texting|contacting)\b/i,
    /\bdo\s+not\s+(message|text|contact|call)\b/i,
    /\bdon't\s+(message|text|contact|call)\b/i,
    /\bunsubscribe\b/i,
    /\b(bhejna\s+band\s+karo|band\s+karo|mat\s+bhejo|message\s+mat\s+karo)\b/i,
    /\b(செய்தி அனுப்ப வேண்டாம்|நிறுத்து)\b/i,
  ];
  return patterns.some((p) => p.test(raw));
}
