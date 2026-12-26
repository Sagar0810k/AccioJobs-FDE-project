export type DateResolution =
  | { ok: true; date: string; dayOffset: number }
  | { ok: false; reason: "sunday" | "out_of_range" | "unknown"; suggestions: string[]; allowed: string[] };

const IST = "Asia/Kolkata";

function partsInIst(date: Date) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { year: get("year"), month: get("month"), day: get("day"), weekday: get("weekday") };
}

export function istDateISO(now: Date): string {
  const p = partsInIst(now);
  return `${p.year}-${p.month}-${p.day}`;
}

function weekdayIndexOfIso(isoDate: string): number {
  // Calendar weekday of YYYY-MM-DD (0 = Sunday).
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}

export function isSundayIst(isoDate: string): boolean {
  return weekdayIndexOfIso(isoDate) === 0;
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function detectOffset(text: string): number | null {
  const t = text.toLowerCase().trim();
  const has = (re: RegExp) => re.test(t);
  if (has(/\b(day after tomorrow|parso)\b/i) || has(/परसों|நாளை மறுநாள்/)) return 2;
  if (has(/\b(tomorrow|tmrw|tmr|tomorow|tommorow|kal)\b/i) || has(/कल|நாளை/)) return 1;
  if (has(/\b(today|aaj)\b/i) || has(/आज|இன்று/)) return 0;
  if (/\bnext week\b/i.test(t)) return 7;
  return null;
}

const WEEKDAY_PATTERNS: Array<{ day: number; re: RegExp }> = [
  { day: 0, re: /\b(sunday|sun)\b/i },
  { day: 0, re: /रविवार|ஞாயிறு|ஞாயிற்றுக்கிழமை/ },
  { day: 1, re: /\b(monday|mon)\b/i },
  { day: 1, re: /सोमवार|திங்கள்|திங்கட்கிழமை/ },
  { day: 2, re: /\b(tuesday|tue|tues)\b/i },
  { day: 2, re: /मंगलवार|செவ்வாய்|செவ்வாய்க்கிழமை/ },
  { day: 3, re: /\b(wednesday|wed)\b/i },
  { day: 3, re: /बुधवार|புதன்|புதன்கிழமை/ },
  { day: 4, re: /\b(thursday|thu|thur|thurs)\b/i },
  { day: 4, re: /गुरुवार|வியாழன்|வியாழக்கிழமை/ },
  { day: 5, re: /\b(friday|fri)\b/i },
  { day: 5, re: /शुक्रवार|வெள்ளி|வெள்ளிக்கிழமை/ },
  { day: 6, re: /\b(saturday|sat)\b/i },
  { day: 6, re: /शनिवार|சனி|சனிக்கிழமை/ },
];

/**
 * Parses a weekday mention (English, Hindi or Tamil) into a day offset from today (IST).
 * "next <weekday>" on the same weekday means next week (+7), not today.
 */
function detectWeekdayOffset(text: string, now: Date): number | null {
  const todayIso = istDateISO(now);
  const todayDow = weekdayIndexOfIso(todayIso);
  for (const { day, re } of WEEKDAY_PATTERNS) {
    const m = text.match(re);
    if (!m) continue;
    let delta = (day - todayDow + 7) % 7;
    const before = text.slice(Math.max(0, (m.index ?? 0) - 16), m.index ?? 0).toLowerCase();
    const isNext = /\b(next|coming|agle|agla)\b/.test(before) || /(अगले|அடுத்த)/.test(before);
    if (isNext && delta === 0) delta = 7;
    return delta;
  }
  return null;
}

/**
 * Valid delivery dates in the 0-3 day window (IST), excluding Sundays and days whose
 * slots are all already over.
 */
export function allowedDeliveryDates(now: Date): string[] {
  const nowIso = istDateISO(now);
  const out: string[] = [];
  for (let i = 0; i <= 3; i++) {
    const d = addDaysIso(nowIso, i);
    if (isSundayIst(d)) continue;
    if (!nextValidSlotForDate(d, now)) continue;
    out.push(d);
  }
  return out;
}

function suggestionsFrom(nowIso: string, now?: Date): string[] {
  if (now) return allowedDeliveryDates(now).slice(0, 2);
  const out: string[] = [];
  for (let i = 0; i <= 3; i++) {
    const d = addDaysIso(nowIso, i);
    if (!isSundayIst(d)) out.push(d);
    if (out.length === 2) break;
  }
  if (out.length < 2) {
    for (let i = 0; i <= 3 && out.length < 2; i++) {
      const d = addDaysIso(nowIso, i);
      if (!out.includes(d)) out.push(d);
    }
  }
  return out.slice(0, 2);
}

export function resolveDeliveryDate(input: { text: string; now: Date }): DateResolution {
  const nowIso = istDateISO(input.now);
  const allowed = allowedDeliveryDates(input.now);
  const suggestions = allowed.length > 0 ? allowed.slice(0, 2) : suggestionsFrom(nowIso, input.now);
  const fail = (reason: "sunday" | "out_of_range" | "unknown"): DateResolution => ({
    ok: false,
    reason,
    suggestions,
    allowed,
  });

  let offset = detectOffset(input.text);
  if (offset === null) offset = detectWeekdayOffset(input.text, input.now);
  if (offset === null) return fail("unknown");
  if (offset < 0 || offset > 3) return fail("out_of_range");
  const date = addDaysIso(nowIso, offset);
  if (isSundayIst(date)) return fail("sunday");
  return { ok: true, date, dayOffset: offset };
}

function istHour(now: Date): number {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: IST, hour: "2-digit", hour12: false });
  const parts = fmt.formatToParts(now);
  const h = parts.find((p) => p.type === "hour")?.value ?? "0";
  const n = Number(h);
  return Number.isFinite(n) ? (n === 24 ? 0 : n) : 0;
}

const SLOT_END_HOUR_IST: Record<string, number> = {
  morning: 12,
  afternoon: 17,
  evening: 20,
};

export function isSlotPastForDate(dateIso: string, slot: "morning" | "afternoon" | "evening", now: Date): boolean {
  const todayIso = istDateISO(now);
  if (dateIso < todayIso) return true;
  if (dateIso > todayIso) return false;
  const endHour = SLOT_END_HOUR_IST[slot] ?? 20;
  return istHour(now) >= endHour;
}

export function nextValidSlotForDate(dateIso: string, now: Date): "morning" | "afternoon" | "evening" | null {
  const slots: Array<"morning" | "afternoon" | "evening"> = ["morning", "afternoon", "evening"];
  for (const s of slots) {
    if (!isSlotPastForDate(dateIso, s, now)) return s;
  }
  return null;
}

export type DateFormatLanguage = "en" | "hi" | "ta" | "hinglish";

function localeForLanguage(language: DateFormatLanguage): string {
  if (language === "hi") return "hi-IN";
  if (language === "ta") return "ta-IN";
  return "en-IN";
}

/** Formats an IST calendar date (YYYY-MM-DD) in the customer's language. */
export function formatDateForLanguage(isoDate: string, language: DateFormatLanguage): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString(localeForLanguage(language), {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}

export function formatAllowedDates(dates: string[], language: DateFormatLanguage): string {
  return dates.map((d) => formatDateForLanguage(d, language)).join(", ");
}
