import { describe, expect, it } from "vitest";
import { getCannedReplies, getCannedReplyById } from "./canned-replies";

const UNSAFE_PROMISE_RE =
  /\b(refund|discount|free delivery|cashback|guarantee|exact time|delivered by|arrive at \d)\b/i;

describe("ops canned replies", () => {
  it("returns safe replies for English, Hindi and Tamil", () => {
    for (const lang of ["en", "hi", "ta"]) {
      const replies = getCannedReplies(lang);
      expect(replies.length).toBeGreaterThanOrEqual(4);
      for (const r of replies) {
        expect(r.id).toBeTruthy();
        expect(r.label).toBeTruthy();
        expect(r.text.trim().length).toBeGreaterThan(10);
        expect(UNSAFE_PROMISE_RE.test(r.text)).toBe(false);
      }
    }
  });

  it("falls back to English for unknown or missing language", () => {
    expect(getCannedReplies("hinglish")).toEqual(getCannedReplies("en"));
    expect(getCannedReplies(null)).toEqual(getCannedReplies("en"));
    expect(getCannedReplies(undefined)).toEqual(getCannedReplies("en"));
  });

  it("returns localized text for Hindi and Tamil", () => {
    const en = getCannedReplyById("ask_preferred_date", "en");
    const hi = getCannedReplyById("ask_preferred_date", "hi");
    const ta = getCannedReplyById("ask_preferred_date", "ta");
    expect(en?.text).toBeTruthy();
    expect(hi?.text).toBeTruthy();
    expect(ta?.text).toBeTruthy();
    expect(hi?.text).not.toBe(en?.text);
    expect(ta?.text).not.toBe(en?.text);
  });

  it("returns null for an unknown id", () => {
    expect(getCannedReplyById("nope", "en")).toBeNull();
  });
});
