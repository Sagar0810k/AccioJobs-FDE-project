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
  if (hasAny(t, [/\b(no|nahi|nah|nope)\b/i, /नहीं/, /இல்லை/])) return "no";
  if (hasAny(t, [/\b(yes|haan|han|ha|sahi|theek|ok|okay|sure|confirm)\b/i, /हाँ/, /सही/, /ठीक/, /ஆம்/, /ஆமாம்/, /சரி/])) return "yes";
  return null;
}

export function detectOptOut(text: string): boolean {
  const raw = text.trim();
  const t = norm(raw).replace(/[!.?,]+$/g, "").trim();
  if (!t) return false;

  if (t === "stop") return true;
  // common wrappers: "please stop", "stop please", "stop it"
  if (/^(please\s+stop|stop\s+please|stop\s+it|kindly\s+stop)$/.test(t)) return true;

  // Clear stop-messaging phrases
  const patterns = [
    /\bstop\s+(messaging|message|messages|sending|texting|contacting)\b/i,
    /\bdo\s+not\s+(message|text|contact|call)\b/i,
    /\bdon't\s+(message|text|contact|call)\b/i,
    /\bunsubscribe\b/i,
    /\b(bhejna\s+band\s+karo|band\s+karo|mat\s+bhejo|message\s+mat\s+karo)\b/i,
    /(செய்தி அனுப்ப வேண்டாம்|நிறுத்து)/,
  ];
  return patterns.some((p) => p.test(raw));
}

export function detectAbuse(text: string): boolean {
  const t = norm(text);
  return hasAny(t, [
    /\b(idiot|idiots|stupid|useless|moron|dumb|nonsense|shit|fuck|bloody|bastard)\b/i,
    /\b(bakwaas|bakwas|chutiya|pagal)\b/i,
  ]);
}

export function detectPromiseRequest(text: string): boolean {
  const t = norm(text);
  return hasAny(t, [
    /\b(refund|discount|free\s+delivery|free\s+shipping|compensation|compensate)\b/i,
    /\b(exact\s+time|exactly\s+at|guarantee|guaranteed|promise)\b/i,
    /\b(\d{1,2}:\d{2}\s*(am|pm)?)\b.*\b(exact|exactly|sharp|guarantee|promise)\b/i,
    /\b(exact|exactly|sharp)\b.*\b(\d{1,2}:\d{2}\s*(am|pm)?)\b/i,
  ]);
}

export function detectPrepaidIntent(text: string): boolean {
  const t = norm(text);
  return hasAny(t, [/\b(prepaid|pay\s+online|online\s+payment|upi|card\s+payment|paid\s+online)\b/i]);
}

export function detectRescheduleIntent(text: string): boolean {
  const t = norm(text);
  return hasAny(t, [/\b(reschedule|re[-\s]?attempt|deliver\s+again|come\s+again|send\s+again|kal\s+aana|aana)\b/i]);
}

export function detectReturnIntent(text: string): boolean {
  const t = norm(text);
  return hasAny(t, [/\b(return|rto|cancel|send\s+back|take\s+back|dont\s+want|don't\s+want|do\s+not\s+want)\b/i]);
}

export function detectKeepIntent(text: string): boolean {
  const t = norm(text);
  return hasAny(t, [/\b(keep|still\s+want|want\s+it|deliver\s+it|continue|proceed)\b/i]);
}

const DATE_TOKEN_RE = /\b(today|tomorrow|kal|parso|aaj|day\s+after\s+tomorrow)\b|(?:कल|परसों|आज|நாளை|நாளைக்கு|இன்று)/i;
const SLOT_TOKEN_RE = /\b(morning|afternoon|evening|subah|dopahar|shaam|sham)\b|(?:सुबह|दोपहर|शाम|காலை|மதியம்|மாலை)/i;
const NEGATION_TOKEN_RE = /\b(not|no|nahi|nah|never|dont|don't|do\s+not|mat|nakko|nako)\b|(?:नहीं|இல்லை|வேண்டாம்)/i;

function tokenIndexNear(haystack: string, needle: RegExp, maxDistance: number): boolean {
  // simple proximity: check if negation appears within maxDistance tokens of the matched token
  const tokens = haystack.split(/\s+/).filter(Boolean);
  // any negation token within distance of any needle token
  for (let i = 0; i < tokens.length; i++) {
    const ti = tokens[i];
    if (!ti || !needle.test(ti)) continue;
    for (let j = 0; j < tokens.length; j++) {
      const tj = tokens[j];
      if (!tj || !NEGATION_TOKEN_RE.test(tj)) continue;
      if (Math.abs(i - j) <= maxDistance) return true;
    }
  }
  return false;
}

export function hasDateMention(text: string): boolean {
  return DATE_TOKEN_RE.test(norm(text));
}

export function hasSlotMention(text: string): boolean {
  return SLOT_TOKEN_RE.test(norm(text));
}

export function detectDateNegation(text: string): boolean {
  const t = norm(text);
  if (!DATE_TOKEN_RE.test(t) || !NEGATION_TOKEN_RE.test(t)) return false;
  return tokenIndexNear(t, DATE_TOKEN_RE, 2);
}

export function detectSlotNegation(text: string): boolean {
  const t = norm(text);
  if (!SLOT_TOKEN_RE.test(t) || !NEGATION_TOKEN_RE.test(t)) return false;
  return tokenIndexNear(t, SLOT_TOKEN_RE, 2);
}

export function hasActionableContent(text: string): boolean {
  const t = norm(text);
  if (detectSlot(text)) return true;
  if (detectPrepaidIntent(text) || detectRescheduleIntent(text) || detectReturnIntent(text) || detectKeepIntent(text)) return true;
  if (detectOptOut(text)) return true;
  // date-like / address-like / pincode-like hints
  if (/\b(today|tomorrow|kal|parso|aaj|day\s+after)\b/i.test(t)) return true;
  if (/\b\d{6}\b/.test(t)) return true;
  if (/\b(address|ghar|pata|landmark|near|flat|house|pincode)\b/i.test(t)) return true;
  if (/\b(morning|afternoon|evening|subah|dopahar|shaam|sham)\b/i.test(t)) return true;
  return false;
}
