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
  if (hasAny(t, [/\b(morning|mrng|morn|subah)\b/i, /सुबह/, /காலை/])) return "morning";
  if (hasAny(t, [/\b(afternoon|dopahar)\b/i, /दोपहर/, /மதியம்/])) return "afternoon";
  if (hasAny(t, [/\b(evening|eve|evng|shaam|sham)\b/i, /शाम/, /மாலை/])) return "evening";
  return null;
}

export function detectYesNo(text: string): YesNo | null {
  const t = norm(text);
  // Check no first for phrases like "not now"? but keep simple.
  if (hasAny(t, [/\b(no|nahi|nah|nope)\b/i, /नहीं/, /இல்லை/])) return "no";
  // A question or a hedge ("not sure", "don't confirm") is never consent.
  if (/\?\s*$|\b(not|don['’]?t|do not|wait)\b/.test(t)) return null;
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
    /\b(msg|sms|call)\s+mat\s+(karo|karna|bhejo)\b/i,
    /(मैसेज|मेसेज|संदेश)\s*मत\s*(भेज|कर)/,
    /(மெசேஜ்|செய்தி)\s*அனுப்பாதீ/,
    // "<channel> … don't <send>" in the same clause, whatever words sit in between.
    /\b(msg|message|messages|sms|call|phone)\b[^,.!?]{0,20}?\b(mat|na)\s+(bhej|kar)\w*/i,
    /\b(msg|message|messages|sms)\b[^,.!?]{0,12}?\bnahi\s+chahiye\b/i,
    /\b(no\s+more|no\s+further)\s+(messages?|texts?|sms|calls?)\b/i,
    /\b(stop|quit)\s+(calling|texting|messaging)\b|\bremove\s+my\s+number\b/i,
    /(मैसेज|मेसेज|संदेश|फ़ोन|फोन|कॉल)[^,।.!?]{0,20}?\s(मत|न|ना)\s+(भेज|कर)/,
    /(मैसेज|मेसेज|संदेश)[^,।.!?]{0,12}?नहीं\s+चाहिए/,
    /(மெசேஜ்|செய்தி|SMS)[^,.!?]{0,12}?(வேண்டாம்|அனுப்பாத)/i,
    /(அழைக்காதீ|கால்\s*பண்ணாதீ)/,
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
  return hasAny(t, [/\b(prepaid|pay\s+online|online\s+pay|online\s+payment|upi|card\s+payment|paid\s+online|payment\s+link|gpay|google\s+pay|phonepe|paytm|(pay|paying)\s+(by|with|via)\s+card)\b/i, /ऑनलाइन\s*(भुगतान|पेमेंट|पे)/, /ஆன்லைனில்|ஆன்லைன்\s*(பணம்|கட்டண)/]);
}

export function detectRescheduleIntent(text: string): boolean {
  const t = norm(text);
  return hasAny(t, [
    /\b(reschedule|re[-\s]?attempt|deliver\s+again|come\s+again|send\s+again|kal\s+aana|aana)\b/i,
    /रीशेड्यूल|दोबारा\s*(डिलीवरी|भेज|आना|आएं)|फिर\s*से\s*(डिलीवरी|भेज)/,
    /மறுதிட்டமிட|மீண்டும்\s*(திட்டமிட|டெலிவரி|அனுப்ப)/,
  ]);
}

export function detectReturnIntent(text: string): boolean {
  const t = norm(text).replace(/’/g, "'");
  // "don't cancel" / "cancel mat karo" asks for the opposite.
  if (/\b(don'?t|do not|never)\s+(cancel|return|send\s+(it\s+)?back)\b|\b(cancel|return|wapas)\s+mat\b|(कैंसल|रद्द|वापस)\s+मत/.test(t)) return false;
  return hasAny(t, [
    /\bnot\s+interested\b/i,
    /\b(didn'?t|did not|never)\s+(place|make|book)\s+(this|the|that|any|an?)?\s*order\b/i,
    /\btake\s+(it|this)\s+back\b/i,
    /\bnahi\s+chahiye\b/i,
    /\b(never|not|didn'?t|did not|haven'?t)\s+order(ed)?\b/i,
    /\border\s+(hi\s+)?nahi\s+(kiya|diya)\b/i,
    /ऑर्डर\s*(ही\s*)?नहीं\s*(किया|दिया)/,
    /ஆர்டர்\s*(செய்யவில்லை|பண்ணவில்லை)/,
    /\b(wapas|vapas)\s+(le|lelo|bhej)/i,
    /\b(return|rto|cancel|send\s+back|take\s+back|dont\s+want|don't\s+want|do\s+not\s+want)\b/i,
    /वापस\s*(भेज|कर|ले|दे|चाहिए)/,
    /ரத்து\s*செய்/,
    /திருப்பி\s*(அனுப்ப|தர|கொடு)/,
  ]);
}

export function detectKeepIntent(text: string): boolean {
  const t = norm(text);
  if (/\b(don'?t|do not|not|never)\s+(want|need)\b/.test(t.replace(/’/g, "'"))) return false;
  return hasAny(t, [
    /\b(keep|still\s+want|want\s+it|deliver\s+it|continue|proceed)\b/i,
    /रखें|रखना|रखो/,
    /வைத்திரு|வைத்திருங்கள்/,
  ]);
}

/**
 * Detects a question about how much the customer has to pay (COD amount / prepaid).
 * Must not match plain statements like "yes, I will pay cash" or "I will pay online".
 */
export function detectPaymentQuestion(text: string): boolean {
  const t = norm(text);
  return hasAny(t, [
    /\bhow\s+much\b.*\b(pay|payment|cod|cash|amount|charges?|money|dena|dena\s+hai)\b/i,
    /\bwhat(?:'s|\s+is)?\s+(the\s+)?(cod|cash|payable|payment|amount|charges?|price|total)\b/i,
    /\b(is\s+there\s+)?(any\s+)?(cod|cash\s+on\s+delivery|payment)\s+(amount|charges?|due|to\s+pay)\b/i,
    /\b(do\s+i\s+(have\s+to\s+|need\s+to\s+)?pay|need\s+to\s+pay\s+(anything|how\s+much)|have\s+to\s+pay\s+anything)\b/i,
    /\b(kitna|kitne)\s+(pay|paisa|paise|dena|denge|amount|bill|paisa\s+dena)\b/i,
    /कितना\s*(पैसा|पैसे|भुगतान|देना|देना\s+है)|कितने\s+पैसे|कैश\s+कितना|भुगतान\s+कितना/,
    /எவ்வளவு\s*(பணம்|கட்ட|செலுத்த|காசு)|எத்தனை\s*பணம்|கட்டணம்\s*எவ்வளவு/,
  ]);
}

const DATE_TOKEN_RE = /\b(today|tomorrow|tmrw|tmr|tomorow|tommorow|kal|parso|aaj|day\s+after\s+tomorrow|sunday|sun|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat)\b|(?:कल|परसों|आज|रविवार|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|நாளை|நாளைக்கு|இன்று|ஞாயிறு|திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி)/i;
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
  // A "not" only negates a day in its own clause: "ghar pe nahi tha, parso theek hai".
  return t.split(/[,.!?;।]/).some(
    (c) => DATE_TOKEN_RE.test(c) && NEGATION_TOKEN_RE.test(c) && tokenIndexNear(c, DATE_TOKEN_RE, 2),
  );
}

export function detectSlotNegation(text: string): boolean {
  const t = norm(text);
  return t.split(/[,.!?;।]/).some(
    (c) => SLOT_TOKEN_RE.test(c) && NEGATION_TOKEN_RE.test(c) && tokenIndexNear(c, SLOT_TOKEN_RE, 2),
  );
}

export function hasActionableContent(text: string): boolean {
  const t = norm(text);
  if (detectSlot(text)) return true;
  if (detectPrepaidIntent(text) || detectRescheduleIntent(text) || detectReturnIntent(text) || detectKeepIntent(text)) return true;
  if (detectOptOut(text)) return true;
  // date-like / address-like / pincode-like hints
  if (DATE_TOKEN_RE.test(t)) return true;
  if (/\b\d{6}\b/.test(t)) return true;
  if (/\b(address|ghar|pata|landmark|near|flat|house|pincode)\b/i.test(t)) return true;
  if (/\b(morning|afternoon|evening|subah|dopahar|shaam|sham)\b/i.test(t)) return true;
  return false;
}
