import { describe, expect, it } from "vitest";
import { t } from "./templates";

const KEYS = [
  "opening_unreachable",
  "opening_future_delivery",
  "opening_address_issue",
  "opening_cod_not_ready",
  "opening_refused",
  "ask_day",
  "ask_slot",
  "ask_address",
  "confirm_reattempt",
  "confirm_address",
  "confirmed_reattempt",
  "confirmed_address",
  "confirmed_prepaid",
  "confirmed_rto",
  "handoff",
  "opted_out",
  "not_understood",
  "sunday_unavailable",
  "opening_generic",
  "refuse_promise",
  "abusive_close",
  "ask_pincode",
  "confirm_prepaid",
  "confirm_rto",
  "handoff_post_done",
  "ask_day_slot_change",
  "slot_over",
  "ask_different_pincode",
  "handoff_bad_pincode",
  "handoff_confirm_missing",
  "ask_pincode_check",
  "out_of_range",
  "ask_address_missing",
  "addr_field_line1",
  "addr_field_landmark",
  "addr_field_pincode",
  "reminder",
] as const;

const LANGS = ["en", "hinglish", "hi", "ta"] as const;

describe("templates", () => {
  it("returns language-specific opening", () => {
    expect(t("en", "opening_unreachable")).toMatch(/delivery attempt/);
    expect(t("hi", "opening_unreachable")).toMatch(/डिलीवरी/);
    expect(t("ta", "opening_unreachable")).toMatch(/டெலிவரி/);
    expect(t("hinglish", "opening_unreachable").toLowerCase()).toMatch(/delivery/);
  });

  it("returns opt-out message", () => {
    expect(t("en", "opted_out")).toMatch(/opted out/i);
  });

  it("has non-empty, non-mojibake text for every language and key", () => {
    for (const lang of LANGS) {
      for (const key of KEYS) {
        const v = t(lang, key);
        expect(v, `${lang}:${key} empty`).toBeTruthy();
        expect(v, `${lang}:${key} replacement char`).not.toMatch(/\uFFFD/);
        expect(v, `${lang}:${key} mojibake question marks`).not.toMatch(/\?{2,}/);
        // should contain at least one letter (any script)
        expect(v, `${lang}:${key} missing letters`).toMatch(/\p{L}/u);
      }
    }
  });
});
