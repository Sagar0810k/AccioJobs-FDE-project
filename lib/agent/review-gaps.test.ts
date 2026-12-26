import { describe, expect, it } from "vitest";
import { handleMessage } from "./engine";
import { detectOptOut, detectReturnIntent } from "./parse";
import { parseAddressParts } from "./address";
import { maskForLlm } from "@/lib/llm/mask";

const now = new Date("2026-12-21T03:30:00Z");
const run = (message: string, reasonCode: string, paymentMode = "COD") =>
  handleMessage({ state: { state: "AWAIT_INTENT", language: "en", attempts: 0, context: {} }, message, now, reasonCode, paymentMode });

describe("opt-out wording", () => {
  it.each(["mujhe aur message mat bhejna", "मुझे फ़ोन या मैसेज न करें", "இனி மெசேஜ் வேண்டாம்", "no more messages please", "phone mat karna", "quit texting me"])("opts out: %s", (t) => {
    expect(detectOptOut(t)).toBe(true);
  });
  it.each(["message nahi aaya", "मैसेज नहीं आया", "I did not get your message", "kal shaam bhej do"])("does not opt out: %s", (t) => {
    expect(detectOptOut(t)).toBe(false);
  });
});

describe("intents for any failure reason", () => {
  it.each(["I never ordered this", "not interested, send it back", "cancel the order", "please take it back", "mujhe ye nahi chahiye"])("confirms RTO: %s", (t) => {
    for (const reason of ["CUSTOMER_NOT_REACHABLE", "COD_NOT_READY", "CUSTOMER_REFUSED"]) {
      const res = run(t, reason);
      expect(res.state.context.actionType).toBe("rto");
      expect(res.actions).toEqual([]);
    }
  });
  it("never reads a negated cancel as a cancel", () => {
    expect(detectReturnIntent("don't cancel it")).toBe(false);
    expect(detectReturnIntent("cancel mat karo")).toBe(false);
  });
  it("offers prepaid on COD deliveries only", () => {
    expect(run("send payment link", "CUSTOMER_NOT_REACHABLE").state.context.actionType).toBe("payment_mode_prepaid");
    expect(run("send payment link", "CUSTOMER_NOT_REACHABLE", "PREPAID").state.context.actionType).toBeUndefined();
  });
  it("reads short forms", () => {
    expect(run("tmrw eve pls", "CUSTOMER_NOT_REACHABLE").state.context).toMatchObject({ date: "2026-12-22", slot: "evening" });
  });
});

describe("address clean-up", () => {
  it("drops the words around the parts", () => {
    expect(parseAddressParts("Flat 9, Lotus Tower. Landmark is Big Bazaar. Pincode is 560038 thanks")).toEqual({ line1: "Flat 9, Lotus Tower", landmark: "Big Bazaar", pincode: "560038" });
    expect(parseAddressParts("please note new address: B-12 Green Park, opposite Metro Station, 110016")).toEqual({ line1: "B-12 Green Park", landmark: "opposite Metro Station", pincode: "110016" });
    expect(parseAddressParts("mera ghar Gupta Bhawan hai, Shiv Mandir ke peeche, pin 226010, phone 9876543210")).toEqual({ line1: "Gupta Bhawan", landmark: "Shiv Mandir ke peeche", pincode: "226010" });
  });
});

describe("masking", () => {
  it("hides names, places and spelled numbers", () => {
    const out = maskForLlm("deliver to Mrs Lakshmi, behind Shiv Mandir, Gupta Bhawan").masked;
    expect(out).not.toMatch(/Lakshmi|Shiv|Gupta/);
    expect(maskForLlm("नौ आठ सात छह पांच चार तीन दो एक शून्य").masked).toBe("[PHONE]");
  });
});
