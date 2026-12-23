export type DateResolution =
  | { ok: true; date: string; dayOffset: number }
  | { ok: false; reason: "sunday" | "out_of_range" | "unknown"; suggestions: string[] };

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

export function isSundayIst(isoDate: string): boolean {
  // Evaluate at noon UTC for the given date; weekday in IST is stable for the date.
  const d = new Date(`${isoDate}T12:00:00Z`);
  return partsInIst(d).weekday === "Sun";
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
  if (has(/\b(tomorrow|kal)\b/i) || has(/कल|நாளை/)) return 1;
  if (has(/\b(today|aaj)\b/i) || has(/आज|இன்று/)) return 0;
  if (/\bnext week\b/i.test(t)) return 7;
  return null;
}

function suggestionsFrom(nowIso: string): string[] {
  const out: string[] = [];
  for (let i = 0; i <= 3; i++) {
    const d = addDaysIso(nowIso, i);
    if (!isSundayIst(d)) out.push(d);
    if (out.length === 2) break;
  }
  // If Sunday took a slot, fill from day 4+ only as fallback? plan says 0-3 only.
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
  const offset = detectOffset(input.text);
  if (offset === null) return { ok: false, reason: "unknown", suggestions: suggestionsFrom(nowIso) };
  if (offset < 0 || offset > 3) return { ok: false, reason: "out_of_range", suggestions: suggestionsFrom(nowIso) };
  const date = addDaysIso(nowIso, offset);
  if (isSundayIst(date)) return { ok: false, reason: "sunday", suggestions: suggestionsFrom(nowIso) };
  return { ok: true, date, dayOffset: offset };
}
